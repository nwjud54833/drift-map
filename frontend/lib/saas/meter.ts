import type { BaselineTokenClaims } from "@/lib/server/baseline-token";
import {
  admit,
  checkLimit,
  digest,
  entitlement,
  inTransaction,
  lockCustomer,
  reserve,
  storage,
  type Access,
  type Tx,
} from "./ledger";
import { recording } from "./rollout";
import { Denied, problem, type Features } from "./policy";

type Options = {
  request?: Request;
  credential?: BaselineTokenClaims;
  feature?: keyof Features;
  writes?: boolean;
  workspaceId?: string;
  snapshots?: number;
  createWorkspace?: boolean;
  documentBytes?: number;
  key?: string;
  cached?: (tx: Tx) => Promise<Response | null>;
};

class AbortResponse extends Error {
  constructor(readonly result: Response) {
    super("Route aborted");
  }
}

export async function issueGrant(
  tx: Tx,
  a: Access,
  workspaceId: string,
  kind: "ci" | "review",
  binding: string,
  expiry?: Date,
) {
  const where = { userId: a.userId, kind, revokedAt: null, expiresAt: { gt: a.now } };
  const existing = await tx.accessGrant.findFirst({ where: { ...where, binding, workspaceId } });
  if (existing) return existing;
  const count = await tx.accessGrant.count({ where });
  await checkLimit(tx, a, kind === "ci" ? "tokens" : "reviews", count + 1);
  if (recording())
    await tx.usageEvent.create({
      data: {
        userId: a.userId,
        operation: "grant.issue",
        resource: kind === "ci" ? "tokens" : "reviews",
        outcome: "created",
        reference: workspaceId,
      },
    });
  return tx.accessGrant.create({
    data: { userId: a.userId, kind, workspaceId, binding, expiresAt: expiry ?? new Date(+a.now + 90 * 86400000) },
  });
}

async function verifyGrant(tx: Tx, a: Access, c: BaselineTokenClaims) {
  const kind = c.scope === "review" ? "review" : "ci";
  const where = { userId: a.userId, workspaceId: c.workspaceId, kind };
  if (c.userId !== a.userId) throw new Denied("Invalid credential.", 401, "token");
  const binding = kind === "review" ? c.baselineSnapshotId + ":" + c.candidateSnapshotId : "workspace";
  // A revoked legacy binding stays revoked, even after a new grant is issued.
  const grant = await tx.accessGrant.findFirst({
    where: { ...where, ...(c.grantId ? { id: c.grantId } : { binding }) },
    orderBy: { issuedAt: "asc" },
  });
  if (!grant && !c.grantId) {
    const owned = await tx.workspace.findFirst({
      where: { id: c.workspaceId, userId: a.userId },
      select: { id: true },
    });
    if (!owned) throw new Denied("Invalid credential.", 401, "token");
    await issueGrant(tx, a, c.workspaceId, kind, binding);
  } else if (!grant || grant.revokedAt || grant.expiresAt <= a.now) {
    throw new Denied("This workspace credential has expired or been revoked.", 401, "token");
  }
}

// One short transaction per operation. Subscription row lock serializes active resource
// checks, changes and plan transitions. Failed handlers unwind the entire reservation.
export async function metered(
  userId: string,
  operation: string,
  options: Options,
  work: (tx: Tx, access: Access) => Promise<Response>,
) {
  const { request, credential, feature, workspaceId, snapshots, createWorkspace, writes } = options;
  const sensitive = !!credential;
  let admitted = false;
  try {
    const rate = await admit(userId, operation, credential?.grantId ?? credential?.workspaceId);
    admitted = true;
    const result = await inTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      const a = await entitlement(tx, userId);
      if (
        a.state === "suspended" &&
        operation !== "billing.read" &&
        operation !== "revoke" &&
        operation !== "cancel"
      ) {
        throw new Denied("Account suspended. Contact support.", 403, "suspended");
      }
      if (credential) await verifyGrant(tx, a, credential);
      if (feature && (!a.features[feature] || (feature === "promotion" && !a.features.ci))) {
        throw new Denied("Your plan does not include this operation.", 403, "feature");
      }
      const key = options.key ?? (request?.method === "POST" ? request.headers.get("idempotency-key") : null);
      if (key != null && !/^[\x21-\x7e]{1,256}$/.test(key))
        throw new Denied("Invalid idempotency key.", 409, "key");
      const requestHash = key ? digest((workspaceId ?? "") + ":" + key) : null;
      if (
        requestHash &&
        (await tx.usageEvent.findUnique({
          where: { userId_operation_requestHash: { userId, operation, requestHash } },
        }))
      ) {
        throw new Denied("Already completed. Refresh to retrieve the saved resource.", 409, "already_completed");
      }
      // Reading a stored comparison is free even when a retry races the original write.
      const cached = await options.cached?.(tx);
      if (cached) {
        if (recording())
          await tx.usageEvent.create({
            data: { userId, operation: "diff.cached", outcome: "ok", reference: workspaceId, createdAt: a.now },
          });
        return cached;
      }
      // Account management, downloads and cleanup stay available after a downgrade.
      const chargeApi = ![
        "workspace.delete",
        "snapshot.delete",
        "workspace.list",
        "workspace.read",
        "snapshot.list",
        "snapshot.read",
        "diff.list",
        "billing.read",
        "request",
        "checkout",
        "cancel",
        "revoke",
        "profile",
      ].includes(operation);
      if (chargeApi) await reserve(tx, a, "apiRequests");
      if (options.documentBytes !== undefined) await checkLimit(tx, a, "documentBytes", options.documentBytes);
      const resource =
        operation === "compare"
          ? "comparisons"
          : operation === "promote" || operation === "baseline.read"
            ? "ci"
            : null;
      if (resource) await reserve(tx, a, resource);
      if (createWorkspace)
        await checkLimit(tx, a, "workspaces", 1 + (await tx.workspace.count({ where: { userId } })));
      if (snapshots) {
        const count = workspaceId
          ? await tx.contractSnapshot.count({ where: { workspaceId, workspace: { userId } } })
          : 0;
        await checkLimit(tx, a, "snapshots", snapshots + count);
      }
      const before = writes ? await storage(tx, userId) : 0;
      const response = await work(tx, a);
      if (!response.ok) throw new AbortResponse(response);
      if (writes) {
        const after = await storage(tx, userId);
        if (after > before) await checkLimit(tx, a, "bytes", after);
      }
      if (recording() || requestHash)
        await tx.usageEvent.create({
          data: {
            userId,
            operation,
            outcome: recording() ? "ok" : "dedupe",
            requestHash,
            resource,
            reference: workspaceId,
            createdAt: a.now,
          },
        });
      if (recording() && (chargeApi || snapshots || createWorkspace))
        await tx.usageEvent.createMany({
          data: [
            ...(chargeApi
              ? [{ userId, operation, resource: "apiRequests", outcome: "debited", createdAt: a.now }]
              : []),
            ...(snapshots
              ? [{ userId, operation, resource: "snapshots", outcome: "created", quantity: snapshots }]
              : []),
            ...(createWorkspace
              ? [{ userId, operation, resource: "workspaces", outcome: "created", quantity: 1 }]
              : []),
          ],
        });
      return response;
    });
    if (!sensitive) {
      result.headers.set("RateLimit-Limit", String(rate.limit));
      result.headers.set("RateLimit-Remaining", String(rate.remaining));
      result.headers.set("RateLimit-Reset", String(rate.reset));
    }
    if (!result.headers.has("Cache-Control")) result.headers.set("Cache-Control", "private, no-store");
    return result;
  } catch (e) {
    const rate = e instanceof Denied && e.code === "rate";
    const outcome = rate ? "rate" : e instanceof Denied ? "rejected" : "failed";
    if (recording() && (admitted || rate))
      await inTransaction((tx) =>
        tx.usageEvent.create({
          data: { userId, operation, outcome, resource: e instanceof Denied ? e.code : null, quantity: 0 },
        }),
      ).catch(() => console.error("DriftMap usage rejection logging failed"));
    if (!(e instanceof Denied || e instanceof AbortResponse))
      console.error("DriftMap accounting transaction failed", operation);
    if (sensitive && e instanceof Denied && e.status === 429)
      return problem(
        new Denied("Hosted operation limit reached. Contact the workspace owner.", 429, "limit", e.retry),
      );
    return e instanceof AbortResponse ? e.result : problem(e);
  }
}
