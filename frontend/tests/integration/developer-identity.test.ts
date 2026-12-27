import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveTestDatabaseUrl } from "./safe-test-target.mjs";

const run = process.env.RUN_DB_TESTS === "1" && Boolean(process.env.TEST_DATABASE_URL);
const suite = run ? describe : describe.skip;

if (run) {
  const url = new URL(resolveTestDatabaseUrl());
  if (url.hostname !== "127.0.0.1" || url.pathname !== "/driftmap_test") {
    throw Error("Developer identity tests require the disposable loopback driftmap_test database.");
  }
  process.env.DATABASE_URL = url.href;
}

const { prisma } = await import("@/lib/db/prisma");
const { inTransaction } = await import("@/lib/saas/ledger");
const { computeS256Challenge, digestSecret } = await import("@/lib/developer/identity-policy");
const {
  authenticateDeveloperToken,
  createPersonalAccessToken,
  decideDeviceAuthorization,
  exchangePkceAuthorizationCode,
  issuePkceAuthorizationCode,
  pollDeviceToken,
  revokeDeveloperCredential,
  revokePersonalAccessToken,
  rotatePersonalAccessToken,
  rotateRefreshToken,
  startDeviceAuthorization,
} = await import("@/lib/developer/identity-service");

suite("Developer identity PostgreSQL 17 integration", () => {
  const userId = `devauth-u-${randomUUID()}`;
  const otherUserId = `devauth-o-${randomUUID()}`;
  const memberUserId = `devauth-m-${randomUUID()}`;
  const wsId = randomUUID();
  const otherWsId = randomUUID();

  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        { id: userId, email: `${userId}@example.test`, name: "Dev A" },
        { id: otherUserId, email: `${otherUserId}@example.test`, name: "Dev B" },
        { id: memberUserId, email: `${memberUserId}@example.test`, name: "Member C" },
      ],
    });
    // The database trigger automatically provisions a free Subscription per User.
    await prisma.workspace.createMany({
      data: [
        { id: wsId, userId, name: "Dev A WS", direction: "response" },
        { id: otherWsId, userId: otherUserId, name: "Dev B WS", direction: "response" },
      ],
    });
  });

  afterAll(async () => {
    await prisma.developerSecurityEvent.deleteMany({
      where: { userId: { in: [userId, otherUserId, memberUserId] } },
    });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId, memberUserId] } } });
  });

  it("enforces PKCE S256, single-use codes, expiry, digest-only storage, and refresh reuse revocation", async () => {
    const verifier = "v".repeat(48);
    const challenge = computeS256Challenge(verifier);
    const redirectUri = "http://127.0.0.1:45555/callback";

    const { code } = await issuePkceAuthorizationCode({
      userId,
      clientKind: "cli",
      redirectUri,
      codeChallenge: challenge,
      state: "state-value-1234567890",
      scopes: ["profile:read", "workspaces:read"],
      workspaceId: wsId,
    });

    const storedCode = await prisma.developerAuthorization.findUnique({
      where: { codeDigest: digestSecret(code) },
    });
    expect(storedCode).not.toBeNull();
    expect(storedCode!.codeDigest).not.toBe(code);

    await expect(
      exchangePkceAuthorizationCode({ code, codeVerifier: "w".repeat(48), redirectUri, clientKind: "cli" }),
    ).rejects.toThrow(/verifier/i);

    await expect(
      exchangePkceAuthorizationCode({ code, codeVerifier: verifier, redirectUri, clientKind: "cli" }),
    ).rejects.toThrow(/already used/i);

    // Expired authorization code rejected cleanly.
    const expiredIssued = await issuePkceAuthorizationCode({
      userId,
      clientKind: "cli",
      redirectUri,
      codeChallenge: challenge,
      state: "state-value-expired-1234",
      scopes: ["profile:read"],
      workspaceId: wsId,
    });
    // CHECK ("expiresAt" > "createdAt") enforces sane timestamp ordering; backdate both to simulate expiry.
    await expect(
      prisma.developerAuthorization.update({
        where: { codeDigest: digestSecret(expiredIssued.code) },
        data: { expiresAt: new Date(Date.now() - 5000) },
      }),
    ).rejects.toThrow(/check constraint|23514/i);
    await prisma.developerAuthorization.update({
      where: { codeDigest: digestSecret(expiredIssued.code) },
      data: { createdAt: new Date(Date.now() - 65_000), expiresAt: new Date(Date.now() - 5000) },
    });
    await expect(
      exchangePkceAuthorizationCode({ code: expiredIssued.code, codeVerifier: verifier, redirectUri, clientKind: "cli" }),
    ).rejects.toThrow(/expired/i);

    const issued2 = await issuePkceAuthorizationCode({
      userId,
      clientKind: "cli",
      redirectUri,
      codeChallenge: challenge,
      state: "state-value-1234567891",
      scopes: ["profile:read"],
      workspaceId: wsId,
    });
    const tokens = await exchangePkceAuthorizationCode({
      code: issued2.code,
      codeVerifier: verifier,
      redirectUri,
      clientKind: "cli",
    });

    // Credential digest must never be usable as a bearer token.
    await expect(authenticateDeveloperToken(digestSecret(tokens.access_token))).rejects.toThrow(/format/i);

    const okPrincipal = await authenticateDeveloperToken(tokens.access_token, ["profile:read"]);
    expect(okPrincipal.userId).toBe(userId);
    await expect(authenticateDeveloperToken(tokens.access_token, ["contracts:write"])).rejects.toThrow(/scope/i);

    const rotated = await rotateRefreshToken(tokens.refresh_token);
    expect(rotated.access_token).not.toBe(tokens.access_token);
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    await expect(rotateRefreshToken(tokens.refresh_token)).rejects.toThrow(/reuse/i);
    await expect(authenticateDeveloperToken(rotated.access_token)).rejects.toThrow(/revoked|expired/i);

    const reuseEvent = await prisma.developerSecurityEvent.findFirst({
      where: { userId, event: "refresh.reuse_detected" },
    });
    expect(reuseEvent).not.toBeNull();
  });

  it("handles concurrent refresh token races safely (at most one succeeds)", async () => {
    const verifier = "r".repeat(48);
    const redirectUri = "http://127.0.0.1:45556/callback";
    const issued = await issuePkceAuthorizationCode({
      userId,
      clientKind: "cli",
      redirectUri,
      codeChallenge: computeS256Challenge(verifier),
      state: "state-concurrent-123456",
      scopes: ["profile:read"],
    });
    const tokens = await exchangePkceAuthorizationCode({
      code: issued.code,
      codeVerifier: verifier,
      redirectUri,
      clientKind: "cli",
    });
    const results = await Promise.allSettled([
      rotateRefreshToken(tokens.refresh_token),
      rotateRefreshToken(tokens.refresh_token),
    ]);
    const okCount = results.filter((r) => r.status === "fulfilled").length;
    const failCount = results.filter((r) => r.status === "rejected").length;
    expect(okCount).toBe(1);
    expect(failCount).toBe(1);
  });

  it("rejects denied and expired device codes without creating a session or allowing reapproval", async () => {
    const sessions = () => prisma.developerSession.count({ where: { userId } });
    const before = await sessions();
    const request = () => startDeviceAuthorization({
      clientKind: "cli", scopes: ["profile:read"], baseUrl: "http://localhost:3000",
    });
    const denied = await request();
    const expired = await request();
    const expiredKey = { deviceCodeDigest: digestSecret(expired.device_code) };
    try {
      await decideDeviceAuthorization({ userId, userCodeRaw: denied.user_code, decision: "deny" });
      await expect(pollDeviceToken(denied.device_code)).rejects.toThrow(/denied/i);
      await prisma.developerDeviceCode.update({
        where: expiredKey,
        data: { createdAt: new Date(Date.now() - 60_000), expiresAt: new Date(Date.now() - 1000) },
      });
      await expect(pollDeviceToken(expired.device_code)).rejects.toThrow(/expired/i);
      for (const pending of [denied, expired]) {
        await expect(decideDeviceAuthorization({
          userId, userCodeRaw: pending.user_code, decision: "approve",
        })).rejects.toThrow(/expired|already processed/i);
      }
      expect(await sessions()).toBe(before);
    } finally {
      await prisma.developerDeviceCode.deleteMany({
        where: { deviceCodeDigest: { in: [expiredKey.deviceCodeDigest, digestSecret(denied.device_code)] } },
      });
    }
  });

  it("handles device authorization approval, slow_down interval backoff, polling, and logout revocation", async () => {
    const start = await startDeviceAuthorization({
      clientKind: "cli",
      scopes: ["profile:read"],
      baseUrl: "https://driftmap.in",
    });
    await expect(pollDeviceToken(start.device_code)).rejects.toThrow(/pending/i);
    await expect(pollDeviceToken(start.device_code)).rejects.toThrow(/frequently/i);
    const afterSlowDown = await prisma.developerDeviceCode.findUnique({
      where: { deviceCodeDigest: digestSecret(start.device_code) },
    });
    expect(afterSlowDown!.intervalSeconds).toBeGreaterThan(start.interval);

    await decideDeviceAuthorization({
      userId,
      userCodeRaw: start.user_code,
      decision: "approve",
      workspaceId: wsId,
    });
    await prisma.developerDeviceCode.update({
      where: { deviceCodeDigest: digestSecret(start.device_code) },
      data: { lastPolledAt: null },
    });
    const tokens = await pollDeviceToken(start.device_code);
    expect(tokens.access_token.startsWith("dma_")).toBe(true);
    const revoked = await revokeDeveloperCredential(tokens.refresh_token, "logout");
    expect(revoked.revoked).toBe(true);
    await expect(authenticateDeveloperToken(tokens.access_token)).rejects.toThrow(/revoked|expired/i);
  });

  it("creates, digests, rotates, revokes PATs, rejects expired rotation, and blocks removed members & cross-tenant access", async () => {
    await expect(
      createPersonalAccessToken({
        userId,
        name: "Cross tenant",
        scopes: ["profile:read"],
        workspaceId: otherWsId,
      }),
    ).rejects.toThrow(/denied/i);

    const created = await createPersonalAccessToken({
      userId,
      name: "CI token",
      scopes: ["profile:read", "workspaces:read"],
      workspaceId: wsId,
      expiresInDays: 30,
    });
    const dbRow = await prisma.personalAccessToken.findUnique({ where: { id: created.metadata.id } });
    expect(dbRow!.tokenDigest).toBe(digestSecret(created.token));
    expect(dbRow!.tokenDigest).not.toBe(created.token);

    const principal = await authenticateDeveloperToken(created.token, ["workspaces:read"]);
    expect(principal.workspaceRestricted).toBe(true);
    expect(principal.workspaceId).toBe(wsId);

    const rotated = await rotatePersonalAccessToken(userId, created.metadata.id);
    await expect(authenticateDeveloperToken(created.token)).rejects.toThrow(/revoked|expired/i);
    const rotPrincipal = await authenticateDeveloperToken(rotated.token, ["profile:read"]);
    expect(rotPrincipal.userId).toBe(userId);

    // Expired PAT cannot be rotated (backdate both createdAt and expiresAt to satisfy CHECK constraint).
    await prisma.personalAccessToken.update({
      where: { id: rotated.metadata.id },
      data: { createdAt: new Date(Date.now() - 60_000), expiresAt: new Date(Date.now() - 1000) },
    });
    await expect(rotatePersonalAccessToken(userId, rotated.metadata.id)).rejects.toThrow(/expired|not found/i);

    await revokePersonalAccessToken(userId, rotated.metadata.id);
    await expect(authenticateDeveloperToken(rotated.token)).rejects.toThrow(/revoked|expired/i);

    // Removed ReviewMember cannot rotate a workspace-restricted PAT or retain workspace binding on exchange.
    await prisma.reviewMember.create({
      data: { workspaceId: wsId, userId: memberUserId, role: "editor" },
    });
    const memberPat = await createPersonalAccessToken({
      userId: memberUserId,
      name: "Member CI",
      scopes: ["profile:read", "workspaces:read"],
      workspaceId: wsId,
    });
    await prisma.reviewMember.delete({
      where: { workspaceId_userId: { workspaceId: wsId, userId: memberUserId } },
    });
    await expect(rotatePersonalAccessToken(memberUserId, memberPat.metadata.id)).rejects.toThrow(/denied/i);
  });

  it("blocks suspended accounts across authorize, exchange, device approve/poll, refresh, auth, and PAT rotate", async () => {
    const verifier = "s".repeat(48);
    const redirectUri = "http://127.0.0.1:45557/callback";
    const issuedBeforeSuspend = await issuePkceAuthorizationCode({
      userId: otherUserId,
      clientKind: "cli",
      redirectUri,
      codeChallenge: computeS256Challenge(verifier),
      state: "state-suspend-123456789",
      scopes: ["profile:read"],
    });
    const liveIssued = await issuePkceAuthorizationCode({
      userId: otherUserId,
      clientKind: "cli",
      redirectUri,
      codeChallenge: computeS256Challenge(verifier),
      state: "state-suspend-live-1234",
      scopes: ["profile:read"],
    });
    const liveTokens = await exchangePkceAuthorizationCode({
      code: liveIssued.code,
      codeVerifier: verifier,
      redirectUri,
      clientKind: "cli",
    });
    const pat = await createPersonalAccessToken({
      userId: otherUserId,
      name: "Susp test",
      scopes: ["profile:read"],
    });
    const devStart = await startDeviceAuthorization({
      clientKind: "cli",
      scopes: ["profile:read"],
      baseUrl: "https://driftmap.in",
    });

    await prisma.subscription.update({
      where: { userId: otherUserId },
      data: { suspended: true, status: "suspended" },
    });
    try {
      await expect(
        issuePkceAuthorizationCode({
          userId: otherUserId,
          clientKind: "cli",
          redirectUri,
          codeChallenge: computeS256Challenge(verifier),
          state: "state-suspend-blocked-1",
          scopes: ["profile:read"],
        }),
      ).rejects.toThrow(/suspended/i);
      await expect(
        exchangePkceAuthorizationCode({
          code: issuedBeforeSuspend.code,
          codeVerifier: verifier,
          redirectUri,
          clientKind: "cli",
        }),
      ).rejects.toThrow(/suspended/i);
      await expect(
        decideDeviceAuthorization({
          userId: otherUserId,
          userCodeRaw: devStart.user_code,
          decision: "approve",
        }),
      ).rejects.toThrow(/suspended/i);
      await expect(rotateRefreshToken(liveTokens.refresh_token)).rejects.toThrow(/suspended/i);
      await expect(authenticateDeveloperToken(pat.token, ["profile:read"])).rejects.toThrow(/suspended/i);
      await expect(rotatePersonalAccessToken(otherUserId, pat.metadata.id)).rejects.toThrow(/suspended/i);
    } finally {
      // A refused approval leaves this code unowned, so user cleanup cannot cascade to it.
      await prisma.developerDeviceCode.deleteMany({
        where: { deviceCodeDigest: digestSecret(devStart.device_code) },
      });
      await prisma.subscription.update({
        where: { userId: otherUserId },
        data: { suspended: false, status: "active" },
      });
    }
  });

  it("enables RLS, enforces expiration CHECK constraints, and never stores raw tokens in security events", async () => {
    const tables = [
      "DeveloperSession",
      "DeveloperRefreshToken",
      "DeveloperAuthorization",
      "DeveloperDeviceCode",
      "PersonalAccessToken",
      "DeveloperSecurityEvent",
    ];
    for (const table of tables) {
      const rows = await inTransaction((tx) =>
        tx.$queryRaw<{ relrowsecurity: boolean }[]>`
          SELECT c.relrowsecurity
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = current_schema() AND c.relname = ${table}
        `,
      );
      expect(rows[0]?.relrowsecurity).toBe(true);
    }

    const events = await prisma.developerSecurityEvent.findMany({
      where: { userId: { in: [userId, otherUserId, memberUserId] } },
    });
    const serialized = JSON.stringify(events);
    expect(serialized).not.toMatch(/\b(dma|dmr|dmc|dmd|dmp)_[A-Za-z0-9_-]{20,}\b/);
  });
});
