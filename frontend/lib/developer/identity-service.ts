import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { checkLimit, entitlement, inTransaction, lockCustomer, type Tx } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import {
  DEVELOPER_CLIENTS,
  TOKEN_POLICY,
  TOKEN_PREFIX,
  digestSecret,
  generateOpaqueToken,
  generateUserCode,
  hasAllScopes,
  isAllowedRedirectUri,
  normalizeUserCode,
  sanitizeLabel,
  sanitizePlatform,
  tokenPrefixForDisplay,
  verifyPkceS256,
  type DeveloperClientKind,
  type DeveloperScope,
} from "./identity-policy";

export interface DeveloperPrincipal {
  userId: string;
  email: string | null;
  name: string | null;
  source: "session" | "pat";
  credentialId: string;
  clientKind: DeveloperClientKind | "pat";
  scopes: DeveloperScope[];
  workspaceId: string | null;
  workspaceRestricted: boolean;
  expiresAt: Date;
  planId: string;
  planName: string;
  subscriptionState: string;
}

export interface TokenPairResponse {
  token_type: "Bearer";
  access_token: string;
  expires_in: number;
  refresh_token: string;
  scope: string;
  session_id: string;
  workspace_id: string | null;
}

export async function recordSecurityEvent(
  tx: Tx,
  input: {
    userId?: string | null;
    event: string;
    clientKind?: string | null;
    targetId?: string | null;
    scopes?: readonly string[];
    metadata?: Record<string, string | number | boolean | null>;
  },
) {
  await tx.developerSecurityEvent.create({
    data: {
      id: randomUUID(),
      userId: input.userId ?? null,
      event: input.event.slice(0, 64),
      clientKind: input.clientKind ? input.clientKind.slice(0, 24) : null,
      targetId: input.targetId ? input.targetId.slice(0, 100) : null,
      scopes: input.scopes ? [...input.scopes] : [],
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
  // Opportunistic bounded retention without paid storage or cron jobs.
  if (Math.random() < 0.05) {
    const cutoff = new Date(Date.now() - TOKEN_POLICY.securityEventRetentionDays * 86400_000);
    await tx.developerSecurityEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
  }
}

async function verifyWorkspaceAccess(
  tx: Tx,
  userId: string,
  workspaceId: string,
): Promise<{ id: string; name: string; role: "owner" | "viewer" | "editor" | "admin" } | null> {
  const owned = await tx.workspace.findFirst({
    where: { id: workspaceId, userId },
    select: { id: true, name: true },
  });
  if (owned) return { id: owned.id, name: owned.name, role: "owner" };
  const member = await tx.reviewMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    select: { role: true, workspace: { select: { id: true, name: true } } },
  });
  if (!member) return null;
  const role = member.role === "admin" || member.role === "editor" ? member.role : "viewer";
  return { id: member.workspace.id, name: member.workspace.name, role };
}

export async function listAccessibleWorkspaces(
  tx: Tx,
  userId: string,
  restrictedWorkspaceId: string | null = null,
) {
  const ownedWhere = restrictedWorkspaceId
    ? { userId, id: restrictedWorkspaceId }
    : { userId };
  const memberWhere = restrictedWorkspaceId
    ? { userId, workspaceId: restrictedWorkspaceId }
    : { userId };

  const [owned, memberships] = await Promise.all([
    tx.workspace.findMany({
      where: ownedWhere,
      orderBy: { updatedAt: "desc" },
      select: {
        id: true,
        name: true,
        direction: true,
        baselineSnapshotId: true,
        candidateSnapshotId: true,
        updatedAt: true,
        _count: { select: { snapshots: true } },
      },
    }),
    tx.reviewMember.findMany({
      where: memberWhere,
      select: {
        role: true,
        workspace: {
          select: {
            id: true,
            name: true,
            direction: true,
            baselineSnapshotId: true,
            candidateSnapshotId: true,
            updatedAt: true,
            _count: { select: { snapshots: true } },
          },
        },
      },
    }),
  ]);

  const seen = new Set(owned.map((w) => w.id));
  return [
    ...owned.map((w) => ({
      id: w.id,
      name: w.name,
      direction: w.direction,
      role: "owner" as const,
      hasBaseline: Boolean(w.baselineSnapshotId),
      hasCandidate: Boolean(w.candidateSnapshotId),
      snapshotCount: w._count.snapshots,
      updatedAt: w.updatedAt.toISOString(),
    })),
    ...memberships
      .filter((m) => !seen.has(m.workspace.id))
      .map((m) => ({
        id: m.workspace.id,
        name: m.workspace.name,
        direction: m.workspace.direction,
        role: m.role as "viewer" | "editor" | "admin",
        hasBaseline: Boolean(m.workspace.baselineSnapshotId),
        hasCandidate: Boolean(m.workspace.candidateSnapshotId),
        snapshotCount: m.workspace._count.snapshots,
        updatedAt: m.workspace.updatedAt.toISOString(),
      })),
  ];
}

export async function issuePkceAuthorizationCode(params: {
  userId: string;
  clientKind: DeveloperClientKind;
  redirectUri: string;
  codeChallenge: string;
  state: string;
  scopes: DeveloperScope[];
  workspaceId?: string | null;
  deviceLabel?: unknown;
  platform?: unknown;
}) {
  if (!isAllowedRedirectUri(params.redirectUri, params.clientKind)) {
    throw new Denied("Invalid redirect URI for this application.", 400, "invalid_redirect_uri");
  }
  const code = generateOpaqueToken(TOKEN_PREFIX.authCode);
  const expiresAt = new Date(Date.now() + TOKEN_POLICY.authCodeTtlSeconds * 1000);

  return inTransaction(async (tx) => {
    const accessCheck = await entitlement(tx, params.userId);
    if (accessCheck.state === "suspended") {
      throw new Denied("Account suspended. Contact support.", 403, "suspended");
    }
    let selectedWorkspaceId: string | null = null;
    if (params.workspaceId) {
      const access = await verifyWorkspaceAccess(tx, params.userId, params.workspaceId);
      if (!access) throw new Denied("Workspace access denied.", 403, "workspace_denied");
      selectedWorkspaceId = access.id;
    }

    await tx.developerAuthorization.create({
      data: {
        codeDigest: digestSecret(code),
        userId: params.userId,
        workspaceId: selectedWorkspaceId,
        clientKind: params.clientKind,
        clientName: DEVELOPER_CLIENTS[params.clientKind].name,
        redirectUri: params.redirectUri,
        codeChallenge: params.codeChallenge,
        codeChallengeMethod: "S256",
        state: params.state.slice(0, 256),
        scopes: params.scopes,
        deviceLabel: sanitizeLabel(params.deviceLabel, DEVELOPER_CLIENTS[params.clientKind].name),
        platform: sanitizePlatform(params.platform),
        expiresAt,
      },
    });
    await recordSecurityEvent(tx, {
      userId: params.userId,
      event: "auth.code_issued",
      clientKind: params.clientKind,
      scopes: params.scopes,
      metadata: { workspaceSelected: Boolean(selectedWorkspaceId) },
    });
    return { code, expiresIn: TOKEN_POLICY.authCodeTtlSeconds };
  });
}

async function createSessionWithTokens(
  tx: Tx,
  params: {
    userId: string;
    workspaceId: string | null;
    clientKind: DeveloperClientKind;
    clientName: string;
    deviceLabel: string;
    platform: string | null;
    scopes: DeveloperScope[];
    now: Date;
    auditEvent: string;
  },
): Promise<TokenPairResponse> {
  const sessionId = randomUUID();
  const familyId = randomUUID();
  const accessToken = generateOpaqueToken(TOKEN_PREFIX.access);
  const refreshToken = generateOpaqueToken(TOKEN_PREFIX.refresh);
  const accessExpiresAt = new Date(+params.now + TOKEN_POLICY.accessTtlSeconds * 1000);
  const sessionExpiresAt = new Date(+params.now + TOKEN_POLICY.refreshSessionTtlSeconds * 1000);

  await tx.developerSession.create({
    data: {
      id: sessionId,
      userId: params.userId,
      workspaceId: params.workspaceId,
      clientKind: params.clientKind,
      clientName: params.clientName,
      deviceLabel: params.deviceLabel,
      platform: params.platform,
      scopes: params.scopes,
      familyId,
      accessDigest: digestSecret(accessToken),
      accessExpiresAt,
      expiresAt: sessionExpiresAt,
      lastUsedAt: params.now,
    },
  });
  await tx.developerRefreshToken.create({
    data: {
      digest: digestSecret(refreshToken),
      sessionId,
      familyId,
      expiresAt: sessionExpiresAt,
    },
  });
  await recordSecurityEvent(tx, {
    userId: params.userId,
    event: params.auditEvent,
    clientKind: params.clientKind,
    targetId: sessionId,
    scopes: params.scopes,
    metadata: { platform: params.platform },
  });

  return {
    token_type: "Bearer",
    access_token: accessToken,
    expires_in: TOKEN_POLICY.accessTtlSeconds,
    refresh_token: refreshToken,
    scope: params.scopes.join(" "),
    session_id: sessionId,
    workspace_id: params.workspaceId,
  };
}

export async function exchangePkceAuthorizationCode(params: {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientKind?: DeveloperClientKind;
}): Promise<TokenPairResponse> {
  const codeDigest = digestSecret(params.code);
  const now = new Date();

  const outcome = await inTransaction<
    { ok: true; tokens: TokenPairResponse } | { ok: false; error: Denied }
  >(async (tx) => {
    const consumed = await tx.$queryRaw<
      {
        codeDigest: string;
        userId: string;
        workspaceId: string | null;
        clientKind: string;
        clientName: string;
        redirectUri: string;
        codeChallenge: string;
        scopes: string[];
        deviceLabel: string | null;
        platform: string | null;
        expiresAt: Date;
      }[]
    >`
      UPDATE "DeveloperAuthorization"
      SET "consumedAt" = ${now}
      WHERE "codeDigest" = ${codeDigest} AND "consumedAt" IS NULL
      RETURNING "codeDigest", "userId", "workspaceId", "clientKind", "clientName",
                "redirectUri", "codeChallenge", "scopes", "deviceLabel", "platform", "expiresAt"
    `;
    if (!consumed.length) {
      await recordSecurityEvent(tx, {
        event: "login.failed",
        clientKind: params.clientKind ?? null,
        metadata: { reason: "invalid_or_reused_code" },
      });
      return { ok: false, error: new Denied("Invalid or already used authorization code.", 400, "invalid_grant") };
    }
    const row = consumed[0];
    if (row.expiresAt <= now) {
      await recordSecurityEvent(tx, {
        userId: row.userId,
        event: "login.failed",
        clientKind: row.clientKind,
        metadata: { reason: "expired_code" },
      });
      return { ok: false, error: new Denied("Authorization code has expired.", 400, "invalid_grant") };
    }
    if (row.redirectUri !== params.redirectUri) {
      await recordSecurityEvent(tx, {
        userId: row.userId,
        event: "login.failed",
        clientKind: row.clientKind,
        metadata: { reason: "redirect_uri_mismatch" },
      });
      return { ok: false, error: new Denied("Redirect URI mismatch.", 400, "invalid_grant") };
    }
    if (params.clientKind && row.clientKind !== params.clientKind) {
      await recordSecurityEvent(tx, {
        userId: row.userId,
        event: "login.failed",
        clientKind: row.clientKind,
        metadata: { reason: "client_mismatch" },
      });
      return { ok: false, error: new Denied("Client mismatch.", 400, "invalid_grant") };
    }
    if (!verifyPkceS256(params.codeVerifier, row.codeChallenge)) {
      await recordSecurityEvent(tx, {
        userId: row.userId,
        event: "login.failed",
        clientKind: row.clientKind,
        metadata: { reason: "pkce_mismatch" },
      });
      return { ok: false, error: new Denied("Invalid PKCE code verifier.", 400, "invalid_grant") };
    }

    const accessCheck = await entitlement(tx, row.userId, now);
    if (accessCheck.state === "suspended") {
      await recordSecurityEvent(tx, {
        userId: row.userId,
        event: "login.failed",
        clientKind: row.clientKind,
        metadata: { reason: "account_suspended" },
      });
      return { ok: false, error: new Denied("Account suspended. Contact support.", 403, "suspended") };
    }
    let workspaceId = row.workspaceId;
    if (workspaceId && !(await verifyWorkspaceAccess(tx, row.userId, workspaceId))) {
      workspaceId = null;
    }

    const clientKind = row.clientKind as DeveloperClientKind;
    const tokens = await createSessionWithTokens(tx, {
      userId: row.userId,
      workspaceId,
      clientKind,
      clientName: row.clientName,
      deviceLabel: row.deviceLabel ?? row.clientName,
      platform: row.platform,
      scopes: row.scopes as DeveloperScope[],
      now,
      auditEvent: "login.pkce.success",
    });
    return { ok: true, tokens };
  });
  if (!outcome.ok) throw outcome.error;
  return outcome.tokens;
}

export async function startDeviceAuthorization(params: {
  clientKind: DeveloperClientKind;
  scopes: DeveloperScope[];
  deviceLabel?: unknown;
  platform?: unknown;
  baseUrl: string;
}) {
  const deviceCode = generateOpaqueToken(TOKEN_PREFIX.deviceCode);
  const now = new Date();
  const expiresAt = new Date(+now + TOKEN_POLICY.deviceCodeTtlSeconds * 1000);
  let userCode = generateUserCode();

  return inTransaction(async (tx) => {
    for (let attempt = 0; attempt < 5; attempt++) {
      const existing = await tx.developerDeviceCode.findUnique({
        where: { userCodeHash: digestSecret(userCode) },
        select: { deviceCodeDigest: true },
      });
      if (!existing) break;
      userCode = generateUserCode();
    }
    await tx.developerDeviceCode.create({
      data: {
        deviceCodeDigest: digestSecret(deviceCode),
        userCodeHash: digestSecret(userCode),
        clientKind: params.clientKind,
        clientName: DEVELOPER_CLIENTS[params.clientKind].name,
        scopes: params.scopes,
        deviceLabel: sanitizeLabel(params.deviceLabel, DEVELOPER_CLIENTS[params.clientKind].name),
        platform: sanitizePlatform(params.platform),
        intervalSeconds: TOKEN_POLICY.devicePollIntervalSeconds,
        expiresAt,
      },
    });
    const verificationUri = `${params.baseUrl.replace(/\/$/, "")}/auth/developer?mode=device`;
    return {
      device_code: deviceCode,
      user_code: userCode,
      verification_uri: verificationUri,
      verification_uri_complete: `${verificationUri}&user_code=${encodeURIComponent(userCode)}`,
      expires_in: TOKEN_POLICY.deviceCodeTtlSeconds,
      interval: TOKEN_POLICY.devicePollIntervalSeconds,
    };
  });
}

export async function lookupDeviceRequest(userCodeRaw: string) {
  const userCode = normalizeUserCode(userCodeRaw);
  if (!userCode) return null;
  return inTransaction(async (tx) => {
    const row = await tx.developerDeviceCode.findUnique({
      where: { userCodeHash: digestSecret(userCode) },
      select: {
        clientKind: true,
        clientName: true,
        scopes: true,
        deviceLabel: true,
        platform: true,
        status: true,
        expiresAt: true,
      },
    });
    if (!row || row.status !== "pending" || row.expiresAt <= new Date()) return null;
    return { ...row, userCode };
  });
}

export async function decideDeviceAuthorization(params: {
  userId: string;
  userCodeRaw: string;
  decision: "approve" | "deny";
  workspaceId?: string | null;
}) {
  const userCode = normalizeUserCode(params.userCodeRaw);
  if (!userCode) throw new Denied("Invalid device verification code.", 400, "invalid_code");
  const now = new Date();
  const userCodeHash = digestSecret(userCode);

  return inTransaction(async (tx) => {
    const accessCheck = await entitlement(tx, params.userId, now);
    if (accessCheck.state === "suspended") {
      throw new Denied("Account suspended. Contact support.", 403, "suspended");
    }
    let selectedWorkspaceId: string | null = null;
    if (params.decision === "approve" && params.workspaceId) {
      const access = await verifyWorkspaceAccess(tx, params.userId, params.workspaceId);
      if (!access) throw new Denied("Workspace access denied.", 403, "workspace_denied");
      selectedWorkspaceId = access.id;
    }
    const nextStatus = params.decision === "approve" ? "approved" : "denied";
    const updated = await tx.$queryRaw<{ clientKind: string; scopes: string[] }[]>`
      UPDATE "DeveloperDeviceCode"
      SET "status" = ${nextStatus},
          "userId" = ${params.userId},
          "workspaceId" = ${selectedWorkspaceId}
      WHERE "userCodeHash" = ${userCodeHash}
        AND "status" = 'pending'
        AND "expiresAt" > ${now}
      RETURNING "clientKind", "scopes"
    `;
    if (!updated.length) {
      throw new Denied("Device code is invalid, expired, or already processed.", 400, "expired_token");
    }
    await recordSecurityEvent(tx, {
      userId: params.userId,
      event: params.decision === "approve" ? "login.device.approved" : "login.device.denied",
      clientKind: updated[0].clientKind,
      scopes: updated[0].scopes,
    });
    return { status: nextStatus };
  });
}

export async function pollDeviceToken(deviceCode: string): Promise<TokenPairResponse> {
  const deviceCodeDigest = digestSecret(deviceCode);
  const now = new Date();

  const outcome = await inTransaction<
    { ok: true; tokens: TokenPairResponse } | { ok: false; error: Denied }
  >(async (tx) => {
    const row = await tx.developerDeviceCode.findUnique({ where: { deviceCodeDigest } });
    if (!row) return { ok: false, error: new Denied("Invalid device code.", 400, "invalid_grant") };
    if (row.expiresAt <= now) return { ok: false, error: new Denied("Device code has expired.", 400, "expired_token") };
    if (row.status === "denied") return { ok: false, error: new Denied("Authorization was denied.", 400, "access_denied") };
    if (row.status === "consumed") return { ok: false, error: new Denied("Device code already used.", 400, "invalid_grant") };

    if (row.lastPolledAt && +now - +row.lastPolledAt < (row.intervalSeconds - 1) * 1000) {
      await tx.$executeRaw`
        UPDATE "DeveloperDeviceCode"
        SET "intervalSeconds" = LEAST("intervalSeconds" + 5, 60)
        WHERE "deviceCodeDigest" = ${deviceCodeDigest}
      `;
      return { ok: false, error: new Denied("Polling too frequently.", 400, "slow_down") };
    }

    if (row.status === "pending") {
      await tx.developerDeviceCode.update({
        where: { deviceCodeDigest },
        data: { lastPolledAt: now },
      });
      return { ok: false, error: new Denied("Authorization pending.", 400, "authorization_pending") };
    }

    const claimed = await tx.$queryRaw<{ userId: string }[]>`
      UPDATE "DeveloperDeviceCode"
      SET "status" = 'consumed', "lastPolledAt" = ${now}
      WHERE "deviceCodeDigest" = ${deviceCodeDigest} AND "status" = 'approved'
      RETURNING "userId"
    `;
    if (!claimed.length || !row.userId) {
      return { ok: false, error: new Denied("Device code already used.", 400, "invalid_grant") };
    }
    const accessCheck = await entitlement(tx, row.userId, now);
    if (accessCheck.state === "suspended") {
      await recordSecurityEvent(tx, {
        userId: row.userId,
        event: "login.failed",
        clientKind: row.clientKind,
        metadata: { reason: "account_suspended" },
      });
      return { ok: false, error: new Denied("Account suspended. Contact support.", 403, "suspended") };
    }
    let workspaceId = row.workspaceId;
    if (workspaceId && !(await verifyWorkspaceAccess(tx, row.userId, workspaceId))) {
      workspaceId = null;
    }
    const tokens = await createSessionWithTokens(tx, {
      userId: row.userId,
      workspaceId,
      clientKind: row.clientKind as DeveloperClientKind,
      clientName: row.clientName,
      deviceLabel: row.deviceLabel ?? row.clientName,
      platform: row.platform,
      scopes: row.scopes as DeveloperScope[],
      now,
      auditEvent: "login.device.success",
    });
    return { ok: true, tokens };
  });
  if (!outcome.ok) throw outcome.error;
  return outcome.tokens;
}

export async function rotateRefreshToken(refreshToken: string): Promise<TokenPairResponse> {
  const refreshDigest = digestSecret(refreshToken);
  const now = new Date();

  const outcome = await inTransaction<
    { ok: true; tokens: TokenPairResponse } | { ok: false; error: Denied }
  >(async (tx) => {
    const existing = await tx.developerRefreshToken.findUnique({
      where: { digest: refreshDigest },
      include: { session: true },
    });
    if (!existing) {
      return { ok: false, error: new Denied("Invalid refresh token.", 401, "invalid_grant") };
    }

    // Reuse detection: spending an already-used refresh token commits full family revocation.
    if (existing.usedAt) {
      await tx.developerSession.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now, revocationReason: "refresh_token_reuse" },
      });
      await recordSecurityEvent(tx, {
        userId: existing.session.userId,
        event: "refresh.reuse_detected",
        clientKind: existing.session.clientKind,
        targetId: existing.sessionId,
      });
      return { ok: false, error: new Denied("Refresh token reuse detected. Session family revoked.", 401, "token_revoked") };
    }

    if (
      existing.expiresAt <= now ||
      existing.session.revokedAt ||
      existing.session.expiresAt <= now
    ) {
      return { ok: false, error: new Denied("Session has expired or been revoked.", 401, "token_revoked") };
    }

    const accessCheck = await entitlement(tx, existing.session.userId, now);
    if (accessCheck.state === "suspended") {
      await recordSecurityEvent(tx, {
        userId: existing.session.userId,
        event: "authz.denied",
        clientKind: existing.session.clientKind,
        targetId: existing.sessionId,
        metadata: { reason: "account_suspended" },
      });
      return { ok: false, error: new Denied("Account suspended. Contact support.", 403, "suspended") };
    }

    const claimed = await tx.$queryRaw<{ digest: string }[]>`
      UPDATE "DeveloperRefreshToken"
      SET "usedAt" = ${now}
      WHERE "digest" = ${refreshDigest} AND "usedAt" IS NULL
      RETURNING "digest"
    `;
    if (!claimed.length) {
      await tx.developerSession.updateMany({
        where: { familyId: existing.familyId, revokedAt: null },
        data: { revokedAt: now, revocationReason: "refresh_token_reuse" },
      });
      await recordSecurityEvent(tx, {
        userId: existing.session.userId,
        event: "refresh.reuse_detected",
        clientKind: existing.session.clientKind,
        targetId: existing.sessionId,
      });
      return { ok: false, error: new Denied("Refresh token reuse detected. Session family revoked.", 401, "token_revoked") };
    }

    const nextAccess = generateOpaqueToken(TOKEN_PREFIX.access);
    const nextRefresh = generateOpaqueToken(TOKEN_PREFIX.refresh);
    const accessExpiresAt = new Date(+now + TOKEN_POLICY.accessTtlSeconds * 1000);

    await tx.developerSession.update({
      where: { id: existing.sessionId },
      data: {
        accessDigest: digestSecret(nextAccess),
        accessExpiresAt,
        lastUsedAt: now,
      },
    });
    await tx.developerRefreshToken.create({
      data: {
        digest: digestSecret(nextRefresh),
        sessionId: existing.sessionId,
        familyId: existing.familyId,
        expiresAt: existing.session.expiresAt,
      },
    });

    return {
      ok: true,
      tokens: {
        token_type: "Bearer",
        access_token: nextAccess,
        expires_in: TOKEN_POLICY.accessTtlSeconds,
        refresh_token: nextRefresh,
        scope: existing.session.scopes.join(" "),
        session_id: existing.sessionId,
        workspace_id: existing.session.workspaceId,
      },
    };
  });
  if (!outcome.ok) throw outcome.error;
  return outcome.tokens;
}

export async function authenticateDeveloperToken(
  token: string,
  requiredScopes: readonly DeveloperScope[] = [],
  now = new Date(),
): Promise<DeveloperPrincipal> {
  const isAccess = token.startsWith(TOKEN_PREFIX.access);
  const isPat = token.startsWith(TOKEN_PREFIX.pat);
  if (!isAccess && !isPat) {
    throw new Denied("Invalid bearer token format.", 401, "invalid_token");
  }
  const tokenDigest = digestSecret(token);

  const outcome = await inTransaction<
    { ok: true; principal: DeveloperPrincipal } | { ok: false; error: Denied }
  >(async (tx) => {
    let principal: Omit<DeveloperPrincipal, "planId" | "planName" | "subscriptionState">;
    if (isAccess) {
      const session = await tx.developerSession.findUnique({
        where: { accessDigest: tokenDigest },
        include: { user: { select: { id: true, email: true, name: true } } },
      });
      if (
        !session ||
        session.revokedAt ||
        session.expiresAt <= now ||
        session.accessExpiresAt <= now
      ) {
        return { ok: false, error: new Denied("Access token is expired or revoked.", 401, "token_expired") };
      }
      await tx.developerSession.update({
        where: { id: session.id },
        data: { lastUsedAt: now },
      });
      principal = {
        userId: session.userId,
        email: session.user.email,
        name: session.user.name,
        source: "session",
        credentialId: session.id,
        clientKind: session.clientKind as DeveloperClientKind,
        scopes: session.scopes as DeveloperScope[],
        workspaceId: session.workspaceId,
        workspaceRestricted: false,
        expiresAt: session.expiresAt,
      };
    } else {
      const pat = await tx.personalAccessToken.findUnique({
        where: { tokenDigest },
        include: { user: { select: { id: true, email: true, name: true } } },
      });
      if (!pat || pat.revokedAt || pat.expiresAt <= now) {
        return { ok: false, error: new Denied("Personal access token is invalid, expired, or revoked.", 401, "token_expired") };
      }
      await tx.personalAccessToken.update({
        where: { id: pat.id },
        data: { lastUsedAt: now },
      });
      principal = {
        userId: pat.userId,
        email: pat.user.email,
        name: pat.user.name,
        source: "pat",
        credentialId: pat.id,
        clientKind: "pat",
        scopes: pat.scopes as DeveloperScope[],
        workspaceId: pat.workspaceId,
        workspaceRestricted: Boolean(pat.workspaceId),
        expiresAt: pat.expiresAt,
      };
    }

    const access = await entitlement(tx, principal.userId, now);
    if (access.state === "suspended") {
      await recordSecurityEvent(tx, {
        userId: principal.userId,
        event: "authz.denied",
        clientKind: principal.clientKind,
        targetId: principal.credentialId,
        metadata: { reason: "account_suspended" },
      });
      return { ok: false, error: new Denied("Account suspended. Contact support.", 403, "suspended") };
    }
    if (requiredScopes.length && !hasAllScopes(principal.scopes, requiredScopes)) {
      await recordSecurityEvent(tx, {
        userId: principal.userId,
        event: "authz.denied",
        clientKind: principal.clientKind,
        targetId: principal.credentialId,
        scopes: requiredScopes,
        metadata: { reason: "insufficient_scope" },
      });
      return { ok: false, error: new Denied("Token lacks required scope.", 403, "insufficient_scope") };
    }

    return {
      ok: true,
      principal: {
        ...principal,
        planId: access.plan.id,
        planName: access.plan.name,
        subscriptionState: access.state,
      },
    };
  });
  if (!outcome.ok) throw outcome.error;
  return outcome.principal;
}

export async function revokeDeveloperCredential(token: string, reason = "logout") {
  const tokenDigest = digestSecret(token);
  const now = new Date();

  return inTransaction(async (tx) => {
    if (token.startsWith(TOKEN_PREFIX.access)) {
      const s = await tx.developerSession.findUnique({ where: { accessDigest: tokenDigest } });
      if (s && !s.revokedAt) {
        await tx.developerSession.update({
          where: { id: s.id },
          data: { revokedAt: now, revocationReason: reason },
        });
        await recordSecurityEvent(tx, {
          userId: s.userId,
          event: "session.revoked",
          clientKind: s.clientKind,
          targetId: s.id,
          metadata: { reason },
        });
        return { revoked: true };
      }
      return { revoked: false };
    }
    if (token.startsWith(TOKEN_PREFIX.refresh)) {
      const rt = await tx.developerRefreshToken.findUnique({
        where: { digest: tokenDigest },
        include: { session: true },
      });
      if (rt && !rt.session.revokedAt) {
        await tx.developerSession.update({
          where: { id: rt.sessionId },
          data: { revokedAt: now, revocationReason: reason },
        });
        await recordSecurityEvent(tx, {
          userId: rt.session.userId,
          event: "session.revoked",
          clientKind: rt.session.clientKind,
          targetId: rt.sessionId,
          metadata: { reason },
        });
        return { revoked: true };
      }
      return { revoked: false };
    }
    if (token.startsWith(TOKEN_PREFIX.pat)) {
      const pat = await tx.personalAccessToken.findUnique({ where: { tokenDigest } });
      if (pat && !pat.revokedAt) {
        await tx.personalAccessToken.update({
          where: { id: pat.id },
          data: { revokedAt: now, revocationReason: reason },
        });
        await recordSecurityEvent(tx, {
          userId: pat.userId,
          event: "token.revoked",
          clientKind: "pat",
          targetId: pat.id,
          metadata: { reason },
        });
        return { revoked: true };
      }
      return { revoked: false };
    }
    return { revoked: false };
  });
}

export async function switchSessionWorkspace(
  principal: DeveloperPrincipal,
  workspaceIdentifier: string,
) {
  if (principal.source !== "session") {
    throw new Denied("Personal access tokens cannot switch active session workspaces.", 400, "unsupported");
  }
  return inTransaction(async (tx) => {
    const workspaces = await listAccessibleWorkspaces(tx, principal.userId);
    const target = workspaces.find(
      (w) => w.id === workspaceIdentifier || w.name.toLowerCase() === workspaceIdentifier.toLowerCase(),
    );
    if (!target) {
      throw new Denied("Workspace not found or access denied.", 404, "workspace_not_found");
    }
    await tx.developerSession.update({
      where: { id: principal.credentialId },
      data: { workspaceId: target.id },
    });
    return target;
  });
}

export async function createPersonalAccessToken(params: {
  userId: string;
  name: string;
  scopes: DeveloperScope[];
  workspaceId?: string | null;
  expiresInDays?: number;
}) {
  const days = Math.min(
    Math.max(1, Math.trunc(params.expiresInDays ?? TOKEN_POLICY.patDefaultTtlDays)),
    TOKEN_POLICY.patMaxTtlDays,
  );
  const name = sanitizeLabel(params.name, "Personal access token");
  const plaintext = generateOpaqueToken(TOKEN_PREFIX.pat);
  const now = new Date();
  const expiresAt = new Date(+now + days * 86400_000);
  const id = randomUUID();

  return inTransaction(async (tx) => {
    await lockCustomer(tx, params.userId);
    const access = await entitlement(tx, params.userId, now);
    if (access.state === "suspended") {
      throw new Denied("Account suspended. Contact support.", 403, "suspended");
    }
    let workspaceId: string | null = null;
    if (params.workspaceId) {
      const ws = await verifyWorkspaceAccess(tx, params.userId, params.workspaceId);
      if (!ws) throw new Denied("Workspace access denied.", 403, "workspace_denied");
      workspaceId = ws.id;
    }

    const activePats = await tx.personalAccessToken.count({
      where: { userId: params.userId, revokedAt: null, expiresAt: { gt: now } },
    });
    const activeGrants = await tx.accessGrant.count({
      where: { userId: params.userId, kind: "ci", revokedAt: null, expiresAt: { gt: now } },
    });
    await checkLimit(tx, access, "tokens", activeGrants + activePats + 1);

    const record = await tx.personalAccessToken.create({
      data: {
        id,
        userId: params.userId,
        workspaceId,
        name,
        tokenDigest: digestSecret(plaintext),
        tokenPrefix: tokenPrefixForDisplay(plaintext),
        scopes: params.scopes,
        expiresAt,
      },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        workspaceId: true,
        expiresAt: true,
        createdAt: true,
      },
    });
    await recordSecurityEvent(tx, {
      userId: params.userId,
      event: "token.created",
      clientKind: "pat",
      targetId: id,
      scopes: params.scopes,
      metadata: { expiresInDays: days, workspaceRestricted: Boolean(workspaceId) },
    });
    return { token: plaintext, metadata: record };
  });
}

export async function rotatePersonalAccessToken(userId: string, tokenId: string) {
  const now = new Date();
  return inTransaction(async (tx) => {
    await lockCustomer(tx, userId);
    const access = await entitlement(tx, userId, now);
    if (access.state === "suspended") {
      throw new Denied("Account suspended. Contact support.", 403, "suspended");
    }
    const existing = await tx.personalAccessToken.findFirst({
      where: { id: tokenId, userId, revokedAt: null, expiresAt: { gt: now } },
    });
    if (!existing) throw new Denied("Token not found, expired, or already revoked.", 404, "not_found");
    if (existing.workspaceId) {
      const ws = await verifyWorkspaceAccess(tx, userId, existing.workspaceId);
      if (!ws) throw new Denied("Workspace access denied.", 403, "workspace_denied");
    }
    const daysLeft = Math.max(
      1,
      Math.min(
        TOKEN_POLICY.patMaxTtlDays,
        Math.ceil((+existing.expiresAt - +existing.createdAt) / 86400_000),
      ),
    );
    const plaintext = generateOpaqueToken(TOKEN_PREFIX.pat);
    const newId = randomUUID();
    const expiresAt = new Date(+now + daysLeft * 86400_000);

    await tx.personalAccessToken.update({
      where: { id: existing.id },
      data: { revokedAt: now, revocationReason: "rotated" },
    });
    const created = await tx.personalAccessToken.create({
      data: {
        id: newId,
        userId,
        workspaceId: existing.workspaceId,
        name: existing.name,
        tokenDigest: digestSecret(plaintext),
        tokenPrefix: tokenPrefixForDisplay(plaintext),
        scopes: existing.scopes,
        expiresAt,
      },
      select: {
        id: true,
        name: true,
        tokenPrefix: true,
        scopes: true,
        workspaceId: true,
        expiresAt: true,
        createdAt: true,
      },
    });
    await recordSecurityEvent(tx, {
      userId,
      event: "token.rotated",
      clientKind: "pat",
      targetId: newId,
      scopes: existing.scopes,
      metadata: { previousTokenId: existing.id },
    });
    return { token: plaintext, metadata: created };
  });
}

export async function revokePersonalAccessToken(userId: string, tokenId: string) {
  const now = new Date();
  return inTransaction(async (tx) => {
    const existing = await tx.personalAccessToken.findFirst({
      where: { id: tokenId, userId, revokedAt: null },
      select: { id: true },
    });
    if (!existing) throw new Denied("Token not found or already revoked.", 404, "not_found");
    await tx.personalAccessToken.update({
      where: { id: tokenId },
      data: { revokedAt: now, revocationReason: "user_revoked" },
    });
    await recordSecurityEvent(tx, {
      userId,
      event: "token.revoked",
      clientKind: "pat",
      targetId: tokenId,
      metadata: { reason: "user_revoked" },
    });
    return { revoked: true };
  });
}

export async function revokeUserSessions(
  userId: string,
  target: { sessionId?: string; clientKind?: "cli" | "vscode" | "all" },
) {
  const now = new Date();
  return inTransaction(async (tx) => {
    let where: Prisma.DeveloperSessionWhereInput = { userId, revokedAt: null };
    let scopeLabel = "all";
    if (target.sessionId) {
      where = { userId, id: target.sessionId, revokedAt: null };
      scopeLabel = "single";
    } else if (target.clientKind === "cli" || target.clientKind === "vscode") {
      where = { userId, clientKind: target.clientKind, revokedAt: null };
      scopeLabel = target.clientKind;
    }
    const result = await tx.developerSession.updateMany({
      where,
      data: { revokedAt: now, revocationReason: "user_revoked" },
    });
    if (result.count > 0) {
      await recordSecurityEvent(tx, {
        userId,
        event: "session.revoked",
        clientKind: target.clientKind === "all" ? null : (target.clientKind ?? null),
        targetId: target.sessionId ?? null,
        metadata: { scope: scopeLabel, count: result.count },
      });
    }
    return { revokedCount: result.count };
  });
}
