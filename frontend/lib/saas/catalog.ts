import type { Tx } from "./ledger";
import { featuresSchema, limitsSchema } from "./policy";

// selfServe means discoverable/requestable. It never authorizes activation.
export const publicOffers = { available: true, OR: [{ selfServe: true }, { id: "free" }] };
const order = ["free", "pro", "team", "enterprise"];

export async function catalog(db: Pick<Tx, "plan">, assignedId?: string) {
  const rows = await db.plan.findMany({
    where: assignedId ? { OR: [publicOffers, { id: assignedId }] } : publicOffers,
    select: {
      id: true, name: true, currency: true, monthlyPaise: true, annualPaise: true,
      selfServe: true, available: true, limits: true, features: true,
    },
    orderBy: { name: "asc" },
  });
  const rank = (id: string) => order.includes(id) ? order.indexOf(id) : order.length;
  return rows.sort((a, b) => rank(a.id) - rank(b.id)).map((row) => ({
    ...row, limits: limitsSchema.parse(row.limits), features: featuresSchema.parse(row.features),
  }));
}

export type Offer = Awaited<ReturnType<typeof catalog>>[number];
