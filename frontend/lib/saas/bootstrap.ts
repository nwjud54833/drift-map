import type { Tx } from "./ledger";

// Operator-only. No route imports this module. Bind an independently verified
// provider subject to the existing Auth.js user before minting the first role.
export async function initializeOwner(
  tx: Tx,
  userId: string,
  provider: "google" | "github",
  subject: string,
  allowlist: string[],
) {
  await tx.$executeRaw`LOCK TABLE "AdminRole" IN SHARE ROW EXCLUSIVE MODE`;
  if (await tx.adminRole.count({ where: { role: "owner" } })) throw Error("Owner already initialized.");
  const [match] = await tx.$queryRaw<{ email: string }[]>`
    SELECT u.email FROM "User" u
    JOIN "Account" a ON a."userId" = u.id
    JOIN "Subscription" s ON s."userId" = u.id
    WHERE u.id=${userId} AND a.provider=${provider} AND a."providerAccountId"=${subject}
      AND u.email IS NOT NULL AND NOT s.suspended AND s.status <> 'suspended'
    FOR SHARE OF u,a,s`;
  if (!match || !allowlist.includes(match.email.trim().toLowerCase())) throw Error("Identity check failed.");
  await tx.adminRole.create({ data: { userId, role: "owner" } });
  await tx.adminAudit.create({
    data: { action: "owner.initialize", target: userId, details: { provider, source: "operator" } },
  });
}
