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
  const wsId = randomUUID();
  const otherWsId = randomUUID();

  beforeAll(async () => {
    await prisma.user.createMany({
      data: [
        { id: userId, email: `${userId}@example.test`, name: "Dev A" },
        { id: otherUserId, email: `${otherUserId}@example.test`, name: "Dev B" },
      ],
    });
    await prisma.subscription.createMany({
      data: [
        { userId, planId: "free", status: "active" },
        { userId: otherUserId, planId: "free", status: "active" },
      ],
    });
    await prisma.workspace.createMany({
      data: [
        { id: wsId, userId, name: "Dev A WS", direction: "response" },
        { id: otherWsId, userId: otherUserId, name: "Dev B WS", direction: "response" },
      ],
    });
  });

  afterAll(async () => {
    await prisma.developerSecurityEvent.deleteMany({ where: { userId: { in: [userId, otherUserId] } } });
    await prisma.user.deleteMany({ where: { id: { in: [userId, otherUserId] } } });
  });

  it("enforces PKCE S256, single-use codes, digest-only storage, and refresh reuse revocation", async () => {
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

  it("handles device authorization approval, polling, and logout revocation", async () => {
    const start = await startDeviceAuthorization({
      clientKind: "cli",
      scopes: ["profile:read"],
      baseUrl: "https://driftmap.in",
    });
    await expect(pollDeviceToken(start.device_code)).rejects.toThrow(/pending/i);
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
    await revokeDeveloperCredential(tokens.refresh_token, "logout");
    await expect(authenticateDeveloperToken(tokens.access_token)).rejects.toThrow(/revoked|expired/i);
  });

  it("creates, digests, rotates, revokes PATs, and blocks cross-tenant workspace restriction", async () => {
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

    await revokePersonalAccessToken(userId, rotated.metadata.id);
    await expect(authenticateDeveloperToken(rotated.token)).rejects.toThrow(/revoked|expired/i);
  });

  it("denies access immediately when account subscription is suspended", async () => {
    const pat = await createPersonalAccessToken({
      userId: otherUserId,
      name: "Susp test",
      scopes: ["profile:read"],
    });
    await prisma.subscription.update({
      where: { userId: otherUserId },
      data: { suspended: true, status: "suspended" },
    });
    await expect(authenticateDeveloperToken(pat.token, ["profile:read"])).rejects.toThrow(/suspended/i);
    await prisma.subscription.update({
      where: { userId: otherUserId },
      data: { suspended: false, status: "active" },
    });
  });

  it("enables RLS on all 6 developer identity tables", async () => {
    const tables = [
      "DeveloperSession",
      "DeveloperRefreshToken",
      "DeveloperAuthorization",
      "DeveloperDeviceCode",
      "PersonalAccessToken",
      "DeveloperSecurityEvent",
    ];
    for (const table of tables) {
      const rows = await prisma.$queryRaw<{ relrowsecurity: boolean }[]>`
        SELECT c.relrowsecurity
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = current_schema() AND c.relname = ${table}
      `;
      expect(rows[0]?.relrowsecurity).toBe(true);
    }
  });
});
