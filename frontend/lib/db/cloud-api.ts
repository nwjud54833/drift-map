import type { ContractChange, ContractDirection, ContractSnapshot, DiffSummary, Workspace } from "@/lib/contract/types";

async function responseError(response: Response, fallback: string): Promise<string> {
  if (response.status === 401) return "Your session expired. Sign in again to use Cloud mode.";
  try {
    const result = await response.json() as { error?: unknown };
    if (typeof result.error === "string" && result.error.trim()) return result.error;
  } catch { /* Use the safe fallback for non-JSON responses. */ }
  return fallback;
}

function sourceFromDb(source: string): ContractSnapshot["samples"][number]["source"] {
  return source === "workspace_import" ? "workspace-import" : source as ContractSnapshot["samples"][number]["source"];
}

export interface OrganizationSummary {
  id: string;
  slug: string;
  name: string;
  plan: "free" | "pro" | "team" | "enterprise";
  isPersonal: boolean;
  memberships?: Array<{ role: "owner" | "admin" | "maintainer" | "viewer" }>;
  _count?: { workspaces: number; memberships: number };
}

export interface ApiTokenSummary {
  id: string;
  name: string;
  prefix: string;
  scopes: Array<"read" | "promote" | "badge" | "review" | "ci">;
  expiresAt: string;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface CiCheckRunSummary {
  id: string;
  workspaceId: string;
  provider: "github_actions" | "cli" | "api";
  branch: string | null;
  prNumber: number | null;
  commitSha: string | null;
  actor: string | null;
  direction: ContractDirection;
  verdict: "pass" | "warn" | "fail" | "error";
  breakingCount: number;
  warningCount: number;
  safeCount: number;
  infoCount: number;
  durationMs: number | null;
  reportUrl: string | null;
  createdAt: string;
}

export interface WebhookEndpointSummary {
  id: string;
  url: string;
  description: string;
  events: string[];
  enabled: boolean;
  signingSecret?: string;
  createdAt: string;
}

export async function listCloudWorkspacesPage(cursor?: string | null): Promise<{ workspaces: Workspace[]; nextCursor: string | null }> {
  const url = cursor ? `/api/v1/workspaces?cursor=${encodeURIComponent(cursor)}` : "/api/v1/workspaces";
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) throw new Error(response.status === 401 ? "Sign in to use Cloud mode." : await responseError(response, "Unable to load cloud workspaces."));
  const body = await response.json() as { workspaces: Array<Record<string, unknown>>; nextCursor?: string | null };
  return {
    workspaces: body.workspaces.map((item) => ({
      id: String(item.id),
      name: String(item.name),
      direction: item.direction as Workspace["direction"],
      baselineSnapshotId: (item.baselineSnapshotId as string | null) ?? null,
      candidateSnapshotId: (item.candidateSnapshotId as string | null) ?? null,
      createdAt: String(item.createdAt),
      updatedAt: String(item.updatedAt),
    })),
    nextCursor: body.nextCursor ?? null,
  };
}

export async function loadCloudWorkbench(): Promise<{ workspaces: Workspace[]; snapshots: ContractSnapshot[] }> {
  const response = await fetch("/api/v1/workspaces", { cache: "no-store" });
  if (!response.ok) throw new Error(response.status === 401 ? "Sign in to use Cloud mode." : await responseError(response, "Unable to load cloud workspaces."));
  const firstPage = await response.json() as { workspaces: Array<Record<string, unknown>>; nextCursor?: string | null };
  const allSummaries = [...firstPage.workspaces];
  let cursor = firstPage.nextCursor ?? null;
  while (cursor) {
    const nextResponse = await fetch(`/api/v1/workspaces?cursor=${encodeURIComponent(cursor)}`, { cache: "no-store" });
    if (!nextResponse.ok) break;
    const nextPage = await nextResponse.json() as { workspaces: Array<Record<string, unknown>>; nextCursor?: string | null };
    allSummaries.push(...nextPage.workspaces);
    cursor = nextPage.nextCursor ?? null;
  }

  const details = await Promise.all(allSummaries.map(async (item) => {
    const detailResponse = await fetch(`/api/v1/workspaces/${String(item.id)}`, { cache: "no-store" });
    if (!detailResponse.ok) throw new Error(await responseError(detailResponse, detailResponse.status === 404 ? "A workspace was removed while it was loading. Refresh to continue." : "Unable to load a cloud workspace."));
    return (await detailResponse.json() as { workspace: Record<string, unknown> }).workspace;
  }));
  const workspaces: Workspace[] = details.map((item) => ({
    id: String(item.id), name: String(item.name), direction: item.direction as Workspace["direction"],
    baselineSnapshotId: item.baselineSnapshotId as string | null, candidateSnapshotId: item.candidateSnapshotId as string | null,
    createdAt: String(item.createdAt), updatedAt: String(item.updatedAt),
  }));
  const snapshots: ContractSnapshot[] = details.flatMap((item) => {
    const rawSnapshots = (item.snapshots as Array<Record<string, unknown>> | undefined) ?? [];
    return rawSnapshots.map((snapshot) => {
      const rawSamples = (snapshot.samples as Array<Record<string, unknown>> | undefined) ?? [];
      return {
        id: String(snapshot.id), workspaceId: String(snapshot.workspaceId), versionLabel: String(snapshot.versionLabel),
        notes: String(snapshot.notes ?? ""), sourceFileName: snapshot.sourceFileName as string | null,
        contract: snapshot.contract as ContractSnapshot["contract"], createdAt: String(snapshot.createdAt),
        samples: rawSamples.map((sample) => ({
          id: String(sample.id), label: String(sample.label), value: sample.value as ContractSnapshot["samples"][number]["value"],
          source: sourceFromDb(String(sample.source)), capturedAt: String(sample.capturedAt),
        })),
      };
    });
  });
  return { workspaces, snapshots };
}

export async function createCloudWorkspace(name: string, direction: Workspace["direction"], organizationId?: string): Promise<Workspace> {
  const response = await fetch("/api/v1/workspaces", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, direction, ...(organizationId ? { organizationId } : {}) }),
  });
  if (!response.ok) throw new Error(response.status === 401 ? "Sign in to create cloud workspaces." : await responseError(response, "Unable to create the cloud workspace."));
  return (await response.json() as { workspace: Workspace }).workspace;
}

async function patchWorkspace(workspaceId: string, data: Record<string, unknown>): Promise<Workspace> {
  const response = await fetch(`/api/v1/workspaces/${workspaceId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Sign in again to use Cloud mode." : response.status === 404 ? "Cloud workspace not found." : "Unable to update the cloud workspace.");
  return (await response.json() as { workspace: Workspace }).workspace;
}

export function renameCloudWorkspace(workspaceId: string, name: string): Promise<Workspace> {
  return patchWorkspace(workspaceId, { name });
}

export function updateCloudWorkspace(workspaceId: string, data: Partial<Pick<Workspace, "direction" | "baselineSnapshotId" | "candidateSnapshotId">>): Promise<Workspace> {
  return patchWorkspace(workspaceId, data);
}

export async function deleteCloudWorkspace(workspaceId: string): Promise<void> {
  const response = await fetch(`/api/v1/workspaces/${workspaceId}`, { method: "DELETE" });
  if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Sign in again to use Cloud mode." : response.status === 404 ? "Cloud workspace not found." : "Unable to delete the cloud workspace.");
}

export async function renameCloudSnapshot(snapshotId: string, versionLabel: string): Promise<ContractSnapshot> {
  const response = await fetch(`/api/v1/snapshots/${snapshotId}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ versionLabel }) });
  if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Sign in again to use Cloud mode." : response.status === 404 ? "Cloud snapshot not found." : "Unable to rename the cloud snapshot.");
  return (await response.json() as { snapshot: ContractSnapshot }).snapshot;
}

export async function deleteCloudSnapshot(snapshotId: string): Promise<void> {
  const response = await fetch(`/api/v1/snapshots/${snapshotId}`, { method: "DELETE" });
  if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Sign in again to use Cloud mode." : response.status === 404 ? "Cloud snapshot not found." : "Unable to delete the cloud snapshot.");
}

export async function createCloudSnapshot(workspaceId: string, versionLabel: string, samples: ContractSnapshot["samples"], sourceFileName: string | null, side: "baseline" | "candidate"): Promise<{ snapshot: ContractSnapshot; workspace: Pick<Workspace, "id" | "baselineSnapshotId" | "candidateSnapshotId" | "updatedAt"> }> {
  const response = await fetch(`/api/v1/workspaces/${workspaceId}/snapshots`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ versionLabel, sourceFileName, side, payloads: samples.map((sample) => sample.value) }) });
  if (!response.ok) throw new Error(response.status === 401 ? "Your session expired. Sign in again to use Cloud mode." : response.status === 404 ? "Cloud workspace not found." : "Unable to save the cloud snapshot.");
  return await response.json() as { snapshot: ContractSnapshot; workspace: Pick<Workspace, "id" | "baselineSnapshotId" | "candidateSnapshotId" | "updatedAt"> };
}

export async function createCloudOpenApiSnapshot(workspaceId: string, versionLabel: string, documentText: string, sourceFileName: string | null, side: "baseline" | "candidate"): Promise<{ snapshot: ContractSnapshot; workspace: Pick<Workspace, "id" | "baselineSnapshotId" | "candidateSnapshotId" | "updatedAt"> }> {
  const response = await fetch(`/api/v1/workspaces/${workspaceId}/snapshots`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ versionLabel, sourceFileName, side, documentText }) });
  if (!response.ok) {
    let message = "Unable to save the OpenAPI snapshot.";
    try { const result = await response.json() as { error?: string }; if (typeof result.error === "string") message = result.error; } catch { /* keep safe generic message */ }
    throw new Error(response.status === 401 ? "Your session expired. Sign in again to use Cloud mode." : response.status === 404 ? "Cloud workspace not found." : message);
  }
  return await response.json() as { snapshot: ContractSnapshot; workspace: Pick<Workspace, "id" | "baselineSnapshotId" | "candidateSnapshotId" | "updatedAt"> };
}

export async function loadOrCreateCloudDiff(workspaceId: string, baselineSnapshotId: string, candidateSnapshotId: string, direction: ContractDirection): Promise<{ id: string; summary: DiffSummary; changes: ContractChange[] }> {
  const query = new URLSearchParams({ workspaceId, baselineSnapshotId, candidateSnapshotId, direction });
  let response = await fetch(`/api/v1/diffs?${query}`, { cache: "no-store" });
  if (response.status === 404) {
    response = await fetch("/api/v1/diffs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ workspaceId, baselineSnapshotId, candidateSnapshotId }) });
  }
  if (!response.ok) {
    if (response.status === 401) throw new Error("Your session expired. Sign in again to use Cloud mode.");
    let message = "Unable to load the saved comparison.";
    try { const result = await response.json() as { error?: string }; if (typeof result.error === "string") message = result.error; } catch { /* keep generic safe message */ }
    throw new Error(message);
  }
  const result = await response.json() as { diff: { id: string; summary: DiffSummary; changes: Array<Record<string, unknown>> } };
  return {
    id: result.diff.id,
    summary: result.diff.summary,
    changes: result.diff.changes.map((row) => ({
      id: String(row.id), pointer: String(row.pointer), kind: String(row.kind).replaceAll("_", "-") as ContractChange["kind"],
      severity: row.severity as ContractChange["severity"], title: String(row.title), explanation: String(row.explanation),
      before: (row.beforeNode ?? null) as ContractChange["before"], after: (row.afterNode ?? null) as ContractChange["after"],
    })),
  };
}

export async function listCloudOrganizations(): Promise<OrganizationSummary[]> {
  const response = await fetch("/api/v1/orgs", { cache: "no-store" });
  if (!response.ok) throw new Error(await responseError(response, "Unable to load organizations."));
  return ((await response.json()) as { organizations: OrganizationSummary[] }).organizations;
}

export async function createCloudOrganization(name: string, slug?: string): Promise<OrganizationSummary> {
  const response = await fetch("/api/v1/orgs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, ...(slug ? { slug } : {}) }),
  });
  if (!response.ok) throw new Error(await responseError(response, "Unable to create organization."));
  return ((await response.json()) as { organization: OrganizationSummary }).organization;
}

export async function listCloudWorkspaceTokens(workspaceId: string): Promise<ApiTokenSummary[]> {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/tokens`, { cache: "no-store" });
  if (!response.ok) throw new Error(await responseError(response, "Unable to load API tokens."));
  return ((await response.json()) as { tokens: ApiTokenSummary[] }).tokens;
}

export async function revokeCloudWorkspaceToken(workspaceId: string, tokenId: string): Promise<void> {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/tokens/${encodeURIComponent(tokenId)}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error(await responseError(response, "Unable to revoke the API token."));
}

export async function listCloudCiRuns(workspaceId: string): Promise<{ runs: CiCheckRunSummary[]; nextCursor: string | null }> {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/ci-runs`, { cache: "no-store" });
  if (!response.ok) throw new Error(await responseError(response, "Unable to load CI check runs."));
  return await response.json() as { runs: CiCheckRunSummary[]; nextCursor: string | null };
}

export async function getCloudRulePolicy(workspaceId: string): Promise<{ failOn: "breaking" | "warning" | "off"; rules: Record<string, string> }> {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/policy`, { cache: "no-store" });
  if (!response.ok) throw new Error(await responseError(response, "Unable to load rule policy."));
  return ((await response.json()) as { policy: { failOn: "breaking" | "warning" | "off"; rules: Record<string, string> } }).policy;
}

export async function updateCloudRulePolicy(workspaceId: string, failOn: "breaking" | "warning" | "off", rules: Record<string, string>) {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/policy`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ failOn, rules }),
  });
  if (!response.ok) throw new Error(await responseError(response, "Unable to update rule policy."));
  return ((await response.json()) as { policy: { failOn: "breaking" | "warning" | "off"; rules: Record<string, string> } }).policy;
}

export async function listCloudWebhooks(workspaceId: string): Promise<WebhookEndpointSummary[]> {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/webhooks`, { cache: "no-store" });
  if (!response.ok) throw new Error(await responseError(response, "Unable to load webhooks."));
  return ((await response.json()) as { webhooks: WebhookEndpointSummary[] }).webhooks;
}

export async function createCloudWebhook(workspaceId: string, payload: { url: string; description?: string; events?: string[] }): Promise<WebhookEndpointSummary> {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/webhooks`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(await responseError(response, "Unable to create webhook endpoint."));
  return ((await response.json()) as { webhook: WebhookEndpointSummary }).webhook;
}

export async function deleteCloudWebhook(workspaceId: string, webhookId: string): Promise<void> {
  const response = await fetch(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/webhooks/${encodeURIComponent(webhookId)}`, {
    method: "DELETE",
  });
  if (!response.ok) throw new Error(await responseError(response, "Unable to delete webhook endpoint."));
}

export async function deleteCloudAccount(): Promise<void> {
  const response = await fetch("/api/v1/user", {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ confirm: "DELETE" }),
  });
  if (!response.ok) throw new Error(await responseError(response, "Unable to delete account."));
}
