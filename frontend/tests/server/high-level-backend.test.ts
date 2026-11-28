import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const prismaMock = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
  $transaction: vi.fn(),
  user: { findUnique: vi.fn(), delete: vi.fn() },
  organization: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), delete: vi.fn(), deleteMany: vi.fn() },
  membership: { findUnique: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), count: vi.fn(), delete: vi.fn() },
  workspace: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  contractSnapshot: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn(), deleteMany: vi.fn() },
  contractDiff: { upsert: vi.fn(), findUnique: vi.fn() },
  contractChange: { deleteMany: vi.fn(), createMany: vi.fn() },
  rulePolicy: { findUnique: vi.fn(), upsert: vi.fn() },
  apiToken: { findUnique: vi.fn(), findMany: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), count: vi.fn() },
  ciCheckRun: { findMany: vi.fn(), create: vi.fn() },
  webhookEndpoint: { findMany: vi.fn(), create: vi.fn(), count: vi.fn(), deleteMany: vi.fn() },
  webhookDelivery: { findMany: vi.fn(), create: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
  auditLog: { create: vi.fn() },
  idempotencyRecord: { findUnique: vi.fn(), upsert: vi.fn(), deleteMany: vi.fn() },
  rateLimitBucket: { deleteMany: vi.fn() },
}));

vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));

import { GET as getOrgs, POST as postOrg } from "@/app/api/v1/orgs/route";
import { POST as postOrgMember, DELETE as deleteOrgMember } from "@/app/api/v1/orgs/[orgId]/members/route";
import { GET as getTokens, POST as postToken } from "@/app/api/v1/workspaces/[workspaceId]/tokens/route";
import { DELETE as deleteToken } from "@/app/api/v1/workspaces/[workspaceId]/tokens/[tokenId]/route";
import { GET as getPolicy, PUT as putPolicy } from "@/app/api/v1/workspaces/[workspaceId]/policy/route";
import { GET as getCiRuns, POST as postCiRun } from "@/app/api/v1/workspaces/[workspaceId]/ci-runs/route";
import { POST as postBatchImport } from "@/app/api/v1/workspaces/import-batch/route";
import { DELETE as deleteUserAccount } from "@/app/api/v1/user/route";
import { POST as runWebhookJob } from "@/app/api/v1/internal/jobs/webhooks/route";
import { POST as runRetentionJob } from "@/app/api/v1/internal/jobs/retention/route";
import { POST as postStripeWebhook } from "@/app/api/v1/webhooks/stripe/route";
import { GET as getBaseline, POST as promoteBaseline } from "@/app/api/v1/workspaces/[workspaceId]/baseline/route";
import { hashApiToken, verifyWorkspaceApiToken } from "@/lib/server/services/token-service";
import { createWorkspaceWebhook, deleteWorkspaceWebhook, processPendingWebhookDeliveries } from "@/lib/server/services/webhook-service";
import { saveSnapshotDiff } from "@/lib/server/services/diff-service";
import { validateHostedBaselineUrl } from "@/bin/driftmap";

const orgId = "11111111-1111-4111-8111-111111111111";
const workspaceId = "22222222-2222-4222-8222-222222222222";
const tokenId = "33333333-3333-4333-8333-333333333333";
const snapshotId = "44444444-4444-4444-8444-444444444444";

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("AUTH_SECRET", "test-secret-with-at-least-32-characters");
  vi.stubEnv("DRIFTMAP_TOKEN_PEPPER", "pepper-secret-with-at-least-32-chars");
  vi.stubEnv("CRON_SECRET", "cron-secret-with-sufficient-length");
  prismaMock.$queryRaw.mockResolvedValue([{ count: 1, resetAt: new Date(Date.now() + 60_000) }]);
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.webhookEndpoint.findMany.mockResolvedValue([]);
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Organizations and RBAC", () => {
  it("lists and creates team organizations with owner membership", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } });
    prismaMock.organization.findMany.mockResolvedValue([{ id: orgId, name: "Acme", slug: "acme", plan: "free", isPersonal: false }]);
    const listRes = await getOrgs(new Request("https://driftmap.in/api/v1/orgs"));
    expect(listRes.status).toBe(200);
    expect(listRes.headers.get("X-Request-Id")).toBeTruthy();

    prismaMock.organization.findUnique.mockResolvedValue(null);
    prismaMock.organization.create.mockResolvedValue({ id: orgId, name: "Acme API", slug: "acme-api", plan: "free", isPersonal: false });
    const createRes = await postOrg(new Request("https://driftmap.in/api/v1/orgs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Acme API", slug: "acme-api" }),
    }));
    expect(createRes.status).toBe(201);
    expect(prismaMock.organization.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        slug: "acme-api",
        memberships: { create: { userId: "user-1", role: "owner" } },
      }),
    }));
  });

  it("blocks non-admin members from adding team members and protects the last owner", async () => {
    authMock.mockResolvedValue({ user: { id: "member-viewer" } });
    prismaMock.membership.findUnique.mockResolvedValue({ organizationId: orgId, userId: "member-viewer", role: "viewer" });

    const forbiddenRes = await postOrgMember(
      new Request(`https://driftmap.in/api/v1/orgs/${orgId}/members`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "new@acme.test", role: "maintainer" }),
      }),
      { params: Promise.resolve({ orgId }) },
    );
    expect(forbiddenRes.status).toBe(403);

    authMock.mockResolvedValue({ user: { id: "owner-1" } });
    prismaMock.membership.findUnique
      .mockResolvedValueOnce({ organizationId: orgId, userId: "owner-1", role: "owner" })
      .mockResolvedValueOnce({ role: "owner" });
    prismaMock.membership.count.mockResolvedValue(1);
    const lastOwnerRes = await deleteOrgMember(
      new Request(`https://driftmap.in/api/v1/orgs/${orgId}/members?userId=owner-1`, { method: "DELETE" }),
      { params: Promise.resolve({ orgId }) },
    );
    expect(lastOwnerRes.status).toBe(409);
  });
});

describe("Revocable DB-backed API tokens", () => {
  it("issues, verifies, updates lastUsedAt, and revokes opaque tokens", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } });
    prismaMock.workspace.findFirst.mockResolvedValue({
      id: workspaceId,
      organizationId: orgId,
      baselineSnapshot: { id: snapshotId, versionLabel: "v1", notes: "", createdAt: new Date(), contract: { nodes: [] } },
      candidateSnapshot: null,
    });
    prismaMock.organization.findUnique.mockResolvedValue({ plan: "team" });
    prismaMock.apiToken.count.mockResolvedValue(0);
    prismaMock.apiToken.create.mockImplementation(async ({ data }: { data: { prefix: string; expiresAt: Date } }) => ({
      id: tokenId,
      prefix: data.prefix,
      expiresAt: data.expiresAt,
    }));

    const issuedRes = await postToken(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/tokens`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "GitHub Actions CI", scopes: ["read", "ci"], expiresInDays: 30 }),
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(issuedRes.status).toBe(201);
    const issued = (await issuedRes.json()) as { id: string; token: string; prefix: string; scopes: string[] };
    expect(issued.token).toMatch(/^dm_read_/);
    expect(issued.scopes).toEqual(["read", "ci"]);

    const storedHash = hashApiToken(issued.token)!;
    prismaMock.apiToken.findUnique.mockResolvedValue({
      id: tokenId,
      organizationId: orgId,
      workspaceId,
      createdByUserId: "user-1",
      scopes: ["read", "ci"],
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    });
    prismaMock.apiToken.update.mockResolvedValue({});

    const verified = await verifyWorkspaceApiToken(issued.token, workspaceId, ["ci"], "203.0.113.5");
    expect(verified).toMatchObject({ userId: "user-1", organizationId: orgId, tokenId, isLegacyHmac: false });
    expect(prismaMock.apiToken.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { tokenHash: storedHash } }));

    // Revoked tokens must fail verification immediately.
    prismaMock.apiToken.findUnique.mockResolvedValue({
      id: tokenId,
      organizationId: orgId,
      workspaceId,
      createdByUserId: "user-1",
      scopes: ["read", "ci"],
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: new Date(),
    });
    expect(await verifyWorkspaceApiToken(issued.token, workspaceId, ["read"])).toBeNull();

    prismaMock.apiToken.findMany.mockResolvedValue([{ id: tokenId, name: "GitHub Actions CI", prefix: issued.prefix }]);
    const listRes = await getTokens(new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/tokens`), {
      params: Promise.resolve({ workspaceId }),
    });
    expect(listRes.status).toBe(200);

    prismaMock.apiToken.updateMany.mockResolvedValue({ count: 1 });
    const revokeRes = await deleteToken(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/tokens/${tokenId}`, { method: "DELETE" }),
      { params: Promise.resolve({ workspaceId, tokenId }) },
    );
    expect(revokeRes.status).toBe(204);
  });
});

describe("Rule policies, CI runs, ETag caching, and Idempotency", () => {
  it("stores validated RULE_* policy overrides and fails unknown rule IDs", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } });
    prismaMock.workspace.findFirst.mockResolvedValue({ id: workspaceId, organizationId: orgId });
    prismaMock.rulePolicy.upsert.mockResolvedValue({
      id: "55555555-5555-4555-8555-555555555555",
      workspaceId,
      failOn: "warning",
      rules: { RULE_OPTIONAL_FIELD_ADDED: "warning" },
    });

    const validRes = await putPolicy(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/policy`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ failOn: "warning", rules: { RULE_OPTIONAL_FIELD_ADDED: "warning" } }),
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(validRes.status).toBe(200);

    const invalidRes = await putPolicy(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/policy`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ failOn: "warning", rules: { RULE_NOT_REAL: "breaking" } }),
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(invalidRes.status).toBe(400);

    prismaMock.rulePolicy.findUnique.mockResolvedValue(null);
    const defaultRes = await getPolicy(new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/policy`), {
      params: Promise.resolve({ workspaceId }),
    });
    expect(await defaultRes.json()).toMatchObject({ policy: { failOn: "breaking", rules: {} } });
  });

  it("records CI check runs via bearer token and supports Idempotency-Key replay/conflict", async () => {
    prismaMock.apiToken.findUnique.mockResolvedValue({
      id: tokenId,
      organizationId: orgId,
      workspaceId,
      createdByUserId: "user-1",
      scopes: ["ci"],
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    });
    prismaMock.apiToken.update.mockResolvedValue({});
    prismaMock.workspace.findFirst.mockResolvedValue({ id: workspaceId, organizationId: orgId });
    prismaMock.idempotencyRecord.findUnique.mockResolvedValue(null);
    prismaMock.idempotencyRecord.upsert.mockResolvedValue({});
    prismaMock.ciCheckRun.create.mockResolvedValue({
      id: "66666666-6666-4666-8666-666666666666",
      workspaceId,
      verdict: "fail",
      breakingCount: 1,
    });

    const payload = {
      provider: "github_actions",
      branch: "feat/orders-v2",
      prNumber: 42,
      commitSha: "abcdef1234567",
      direction: "response",
      verdict: "fail",
      breakingCount: 1,
      warningCount: 0,
      safeCount: 0,
      infoCount: 0,
    };

    const res = await postCiRun(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/ci-runs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer dm_ci_12345678.secretvalue",
          "idempotency-key": "ci-run-42-abcdef1",
        },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(res.status).toBe(201);

    // Replay same key & body
    prismaMock.idempotencyRecord.findUnique.mockResolvedValue({
      requestHash: (await import("@/lib/server/idempotency")).hashRequestPayload(payload),
      statusCode: 201,
      responseBody: { run: { id: "66666666-6666-4666-8666-666666666666" } },
      expiresAt: new Date(Date.now() + 60_000),
    });
    const replayRes = await postCiRun(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/ci-runs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer dm_ci_12345678.secretvalue",
          "idempotency-key": "ci-run-42-abcdef1",
        },
        body: JSON.stringify(payload),
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(replayRes.status).toBe(201);
    expect(replayRes.headers.get("Idempotency-Replayed")).toBe("true");
    expect(prismaMock.ciCheckRun.create).toHaveBeenCalledTimes(1);

    // Mismatched body with same key -> 409
    const conflictRes = await postCiRun(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/ci-runs`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer dm_ci_12345678.secretvalue",
          "idempotency-key": "ci-run-42-abcdef1",
        },
        body: JSON.stringify({ ...payload, breakingCount: 9 }),
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(conflictRes.status).toBe(409);

    authMock.mockResolvedValue({ user: { id: "user-1" } });
    prismaMock.ciCheckRun.findMany.mockResolvedValue([]);
    const listRes = await getCiRuns(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/ci-runs`),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(listRes.status).toBe(200);
  });

  it("returns 304 Not Modified on matching ETag for GET baseline and deduplicates identical promotions", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } });
    prismaMock.workspace.findFirst.mockResolvedValue({
      id: workspaceId,
      name: "Orders",
      direction: "response",
      baselineSnapshot: {
        id: snapshotId,
        versionLabel: "v1",
        contentSha256: "abc123",
        contract: { rootKinds: ["object"], nodes: [], fingerprint: "fp", generatedAt: "2026-11-01T00:00:00.000Z", inferenceVersion: 1 },
        samples: [{ value: { id: 1 } }],
      },
    });

    const first = await getBaseline(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/baseline`),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(first.status).toBe(200);
    const etag = first.headers.get("ETag")!;
    expect(etag).toContain(snapshotId);

    const second = await getBaseline(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/baseline`, {
        headers: { "if-none-match": etag },
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(second.status).toBe(304);

    // Promote identical payload -> deduplicated without creating duplicate ContractSnapshot
    const { hashRequestPayload } = await import("@/lib/server/idempotency");
    void hashRequestPayload;
    prismaMock.apiToken.findUnique.mockResolvedValue({
      id: tokenId,
      organizationId: orgId,
      workspaceId,
      createdByUserId: "user-1",
      scopes: ["promote"],
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
    });
    prismaMock.apiToken.update.mockResolvedValue({});
    const { inferContract } = await import("@/lib/contract/infer");
    const { parseImportArtifact } = await import("@/lib/workbench/import-artifact");
    const { prepareSnapshotStorage } = await import("@/lib/server/storage");
    const doc = JSON.stringify({ id: "order-1" });
    const parsed = parseImportArtifact(doc, { source: "workspace-import" });
    if (!parsed.ok || parsed.artifact.format !== "samples") throw new Error("Expected samples");
    const contract = inferContract(parsed.artifact.samples);
    const storage = await prepareSnapshotStorage({ workspaceId, contract, samples: parsed.artifact.samples });

    prismaMock.workspace.findFirst.mockResolvedValue({
      id: workspaceId,
      organizationId: orgId,
      baselineSnapshotId: snapshotId,
      baselineSnapshot: { id: snapshotId, versionLabel: "v1", createdAt: new Date(), contentSha256: storage.contentSha256 },
    });
    const promoRes = await promoteBaseline(
      new Request(`https://driftmap.in/api/v1/workspaces/${workspaceId}/baseline`, {
        method: "POST",
        headers: { authorization: "Bearer dm_promote_12345678.secret", "content-type": "application/json" },
        body: JSON.stringify({ document: doc }),
      }),
      { params: Promise.resolve({ workspaceId }) },
    );
    expect(promoRes.status).toBe(200);
    expect(await promoRes.json()).toMatchObject({ status: "promoted", deduplicated: true, snapshot: { id: snapshotId } });
    expect(prismaMock.contractSnapshot.create).not.toHaveBeenCalled();
  });
});

describe("Batch import, self-service deletion, internal jobs, Stripe, and CLI host allowlist", () => {
  it("imports local IndexedDB workspaces in batch and supports self-service account deletion", async () => {
    authMock.mockResolvedValue({ user: { id: "user-1" } });
    prismaMock.organization.findUnique.mockResolvedValue({ id: orgId, slug: "personal-user-1", name: "Personal", plan: "free", isPersonal: true });
    prismaMock.membership.upsert.mockResolvedValue({});
    prismaMock.workspace.create.mockResolvedValue({ id: workspaceId, name: "Local WS", direction: "response", createdAt: new Date() });
    prismaMock.contractSnapshot.create.mockResolvedValue({ id: snapshotId });
    prismaMock.workspace.update.mockResolvedValue({});

    const importRes = await postBatchImport(new Request("https://driftmap.in/api/v1/workspaces/import-batch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workspaces: [{
          name: "Local WS",
          direction: "response",
          snapshots: [{ versionLabel: "v1", role: "baseline", payloads: [{ id: 1 }] }],
        }],
      }),
    }));
    expect(importRes.status).toBe(201);
    expect(await importRes.json()).toMatchObject({ workspaces: [{ id: workspaceId, baselineSnapshotId: snapshotId }] });

    prismaMock.user.findUnique.mockResolvedValue({ id: "user-1" });
    prismaMock.contractSnapshot.findMany.mockResolvedValue([]);
    prismaMock.organization.findMany.mockResolvedValue([{ id: orgId }]);
    prismaMock.workspace.deleteMany.mockResolvedValue({ count: 1 });
    prismaMock.organization.deleteMany.mockResolvedValue({ count: 1 });
    prismaMock.user.delete.mockResolvedValue({});
    const deleteRes = await deleteUserAccount(new Request("https://driftmap.in/api/v1/user", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm: "DELETE" }),
    }));
    expect(deleteRes.status).toBe(204);
  });

  it("protects internal cron jobs with CRON_SECRET and verifies Stripe webhook signatures", async () => {
    const unauthorizedJob = await runWebhookJob(new Request("https://driftmap.in/api/v1/internal/jobs/webhooks", { method: "POST" }));
    expect(unauthorizedJob.status).toBe(401);

    prismaMock.webhookDelivery.findMany.mockResolvedValue([]);
    const okWebhookJob = await runWebhookJob(new Request("https://driftmap.in/api/v1/internal/jobs/webhooks", {
      method: "POST",
      headers: { authorization: "Bearer cron-secret-with-sufficient-length" },
    }));
    expect(okWebhookJob.status).toBe(200);

    prismaMock.rateLimitBucket.deleteMany.mockResolvedValue({ count: 2 });
    prismaMock.idempotencyRecord.deleteMany.mockResolvedValue({ count: 1 });
    prismaMock.webhookDelivery.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.workspace.findMany.mockResolvedValue([]);
    const okRetentionJob = await runRetentionJob(new Request("https://driftmap.in/api/v1/internal/jobs/retention", {
      method: "POST",
      headers: { authorization: "Bearer cron-secret-with-sufficient-length" },
    }));
    expect(okRetentionJob.status).toBe(200);
    expect(await okRetentionJob.json()).toMatchObject({ status: "ok", prunedRateLimitBuckets: 2, prunedIdempotencyRecords: 1 });

    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_test_secret");
    const stripeBody = JSON.stringify({
      type: "checkout.session.completed",
      data: { object: { customer: "cus_123", subscription: "sub_123", metadata: { organizationId: orgId, plan: "team" } } },
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", "whsec_test_secret").update(`${ts}.${stripeBody}`).digest("hex");
    prismaMock.organization.updateMany.mockResolvedValue({ count: 1 });

    const stripeRes = await postStripeWebhook(new Request("https://driftmap.in/api/v1/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": `t=${ts},v1=${sig}` },
      body: stripeBody,
    }));
    expect(stripeRes.status).toBe(200);
    expect(prismaMock.organization.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: orgId },
      data: expect.objectContaining({ plan: "team" }),
    }));
  });

  it("supports DRIFTMAP_ALLOWED_HOSTS while keeping driftmap.in as the secure default", () => {
    const customUrl = `https://staging.driftmap.internal/api/v1/workspaces/${workspaceId}/baseline`;
    expect(validateHostedBaselineUrl(customUrl)).toBeNull();
    vi.stubEnv("DRIFTMAP_ALLOWED_HOSTS", "staging.driftmap.internal");
    expect(validateHostedBaselineUrl(customUrl)?.hostname).toBe("staging.driftmap.internal");
  });

  it("blocks private webhook URLs, rotates failed deliveries to dead after 5 attempts, and applies workspace RulePolicy in diffs", async () => {
    prismaMock.workspace.findFirst.mockResolvedValue({
      id: workspaceId,
      organizationId: orgId,
      direction: "response",
    });

    await expect(
      createWorkspaceWebhook("user-1", workspaceId, {
        url: "https://127.0.0.1/hook",
        description: "bad",
        events: ["breaking-drift"],
        enabled: true,
      }),
    ).rejects.toThrow("Webhook URL must be a public HTTPS endpoint");

    prismaMock.organization.findUnique.mockResolvedValue({ plan: "team" });
    prismaMock.webhookEndpoint.count.mockResolvedValue(0);
    prismaMock.webhookEndpoint.create.mockResolvedValue({
      id: tokenId,
      url: "https://hooks.example.test/drift",
      description: "prod",
      events: ["breaking-drift"],
      enabled: true,
      createdAt: new Date(),
    });

    const endpoint = await createWorkspaceWebhook("user-1", workspaceId, {
      url: "https://hooks.example.test/drift",
      description: "prod",
      events: ["breaking-drift"],
      enabled: true,
    });
    expect(endpoint.signingSecret).toMatch(/^whsec_/);

    prismaMock.webhookDelivery.findMany.mockResolvedValue([
      {
        id: "77777777-7777-4777-8777-777777777777",
        event: "breaking-drift",
        payload: { event: "breaking-drift" },
        attempts: 4,
        endpoint: { url: "https://127.0.0.1/blocked", signingSecret: "whsec_test" },
      },
    ]);
    prismaMock.webhookDelivery.update.mockResolvedValue({});
    const summary = await processPendingWebhookDeliveries(10);
    expect(summary).toEqual({ processed: 1, delivered: 0, failed: 0, dead: 1 });
    expect(prismaMock.webhookDelivery.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "dead", attempts: 5 }),
    }));

    prismaMock.webhookEndpoint.deleteMany.mockResolvedValue({ count: 1 });
    await deleteWorkspaceWebhook("user-1", workspaceId, tokenId);

    // RulePolicy overrides optional-field-added from safe -> warning when saving snapshot diff
    const { inferContract } = await import("@/lib/contract/infer");
    const { parsePayloadText } = await import("@/lib/contract/parse");
    const baseContract = inferContract(parsePayloadText(JSON.stringify([{ id: 1 }]), { source: "paste" }));
    const candContract = inferContract(parsePayloadText(JSON.stringify([{ id: 1, extra: "x" }]), { source: "paste" }));
    prismaMock.rulePolicy.findUnique.mockResolvedValue({ rules: { RULE_OPTIONAL_FIELD_ADDED: "warning" } });
    prismaMock.contractSnapshot.findFirst
      .mockResolvedValueOnce({ id: snapshotId, workspaceId, contract: baseContract })
      .mockResolvedValueOnce({ id: "88888888-8888-4888-8888-888888888888", workspaceId, contract: candContract });
    prismaMock.contractDiff.upsert.mockResolvedValue({ id: "99999999-9999-4999-8999-999999999999" });
    prismaMock.contractChange.deleteMany.mockResolvedValue({});
    prismaMock.contractChange.createMany.mockResolvedValue({});
    prismaMock.contractDiff.findUnique.mockResolvedValue({ id: "99999999-9999-4999-8999-999999999999", changes: [] });

    await saveSnapshotDiff("user-1", {
      workspaceId,
      baselineSnapshotId: snapshotId,
      candidateSnapshotId: "88888888-8888-4888-8888-888888888888",
    });
    expect(prismaMock.contractChange.createMany).toHaveBeenCalledWith(expect.objectContaining({
      data: [expect.objectContaining({ pointer: "/extra", severity: "warning" })],
    }));
  });
});
