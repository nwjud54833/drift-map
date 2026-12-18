import type { Tx } from "./ledger";
import { Denied } from "./policy";
export async function staff(tx: Tx, userId: string) {
  const [row] = await tx.$queryRaw<
    { role: import("@/generated/prisma/client").StaffRole }[]
  >`SELECT role::text FROM "AdminRole" WHERE "userId"=${userId} FOR SHARE`;
  const s = await tx.subscription.findUnique({ where: { userId } });
  if (!row || !s || s.suspended || s.status === "suspended")
    throw new Denied("Administrative role required.", 403, "role");
  return row.role;
}
