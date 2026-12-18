import { labels, type Resource } from "./policy";
import type { Access, Tx } from "./ledger";

type Notice = { key: string; kind: string; message: string };
export function thresholds(
  resource: Resource,
  used: number,
  max: number | "unlimited",
  window: string,
): Notice[] {
  if (max === "unlimited" || max <= 0 || used * 100 < 80 * max) return [];
  const level = used >= max ? 100 : used * 10 >= max * 9 ? 90 : 80;
  return [
    {
      key: `limit:${resource}:${window}:${level}`,
      kind: "Usage",
      message: `${labels[resource]} reached ${level}% of your allowance (${used.toLocaleString("en-US")} of ${max.toLocaleString("en-US")}).`,
    },
  ];
}
export async function notify(tx: Tx, userId: string, entries: Notice[]) {
  if (entries.length)
    await tx.notification.createMany({ data: entries.map((n) => ({ ...n, userId })), skipDuplicates: true });
}
export function expiry(a: Access): Notice[] {
  const end = a.subscription.endsAt;
  if (!end || !["trialing", "active"].includes(a.state) || a.subscription.planId === "free") return [];
  const left = (+end - +a.now) / 86400000;
  if (left <= 0 || left > 7) return [];
  const kind = a.state === "trialing" ? "Trial" : "Subscription";
  return [
    {
      kind,
      key: `expires:${kind}:${end.toISOString()}:${left <= 1 ? 1 : 7}`,
      message: `Your ${a.plan.name} ${kind.toLowerCase()} ends on ${end.toISOString().slice(0, 16).replace("T", " ")} UTC.`,
    },
  ];
}
export async function inbox(tx: Tx, userId: string, page: number) {
  const unread = await tx.notification.count({ where: { userId, readAt: null } });
  const rows = await tx.notification.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { key: "asc" }],
    select: { key: true, kind: true, message: true, readAt: true, createdAt: true },
    skip: page * 20,
    take: 21,
  });
  return { unread, items: rows.slice(0, 20), more: rows.length > 20, page };
}
export type Inbox = Awaited<ReturnType<typeof inbox>>;
