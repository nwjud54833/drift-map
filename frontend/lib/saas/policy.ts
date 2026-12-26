import { z } from "zod";
import type { Subscription } from "@/generated/prisma/client";

const quantity = (max = 1_000_000_000, min = 0) =>
  z.union([z.number().int().min(min).max(max), z.literal("unlimited")]);
export const limitsSchema = z
  .object({
    comparisons: quantity(),
    daily: quantity(),
    apiRequests: quantity(),
    documentBytes: quantity(4 * 1024 * 1024),
    workspaces: quantity(),
    snapshots: quantity(),
    tokens: quantity(),
    ci: quantity(),
    reviews: quantity(),
    bytes: quantity(1_000_000_000_000_000),
    rpm: quantity(100000, 1),
    burst: quantity(100000, 1),
  })
  .strict();
export const featuresSchema = z
  .object({
    cloud: z.boolean(),
    ci: z.boolean(),
    promotion: z.boolean(),
    reviews: z.boolean(),
  })
  .strict();
export type Limits = z.infer<typeof limitsSchema>;
export type Features = z.infer<typeof featuresSchema>;
export type Resource = keyof Limits;
export const labels: Record<Resource, string> = {
  comparisons: "Monthly comparisons",
  daily: "Daily comparisons",
  apiRequests: "Monthly API operations",
  documentBytes: "Maximum document bytes",
  workspaces: "Cloud workspaces",
  snapshots: "Snapshots per workspace",
  tokens: "Active API tokens",
  ci: "Hosted CI operations",
  reviews: "Active shared reviews",
  bytes: "Stored bytes",
  rpm: "Requests per minute",
  burst: "Requests per ten seconds",
};

export function utcDay(now: Date) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return { start, end: new Date(+start + 86400000) };
}

export function accessState(s: Subscription, now: Date) {
  if (s.suspended || s.status === "suspended") return "suspended";
  if (s.status === "past_due") return s.graceUntil && now < s.graceUntil ? "past_due" : "expired";
  if (s.status === "expired" || s.status === "canceled") return s.status;
  if (s.status === "trialing" && !s.endsAt) return "expired";
  if (s.endsAt && s.endsAt <= now) return s.cancelAtEnd ? "canceled" : "expired";
  return s.status;
}

// Clamp month ends without drifting after February. Annual plans still have monthly quotas.
export function monthBoundary(anchor: Date, offset: number) {
  const d = new Date(anchor);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + offset);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(anchor.getUTCDate(), last));
  return d;
}

export function windowFor(now: Date, anchor?: Date) {
  const base = anchor ?? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  let n = (now.getUTCFullYear() - base.getUTCFullYear()) * 12 + now.getUTCMonth() - base.getUTCMonth();
  if (monthBoundary(base, n) > now) n--;
  return { start: monthBoundary(base, n), end: monthBoundary(base, n + 1) };
}

export class Denied extends Error {
  constructor(
    message: string,
    readonly status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503,
    readonly code: string,
    readonly retry?: number,
    readonly limit?: number,
  ) {
    super(message);
  }
}
export function problem(e: unknown) {
  const reason =
    e instanceof Denied ? e : new Denied("Accounting is unavailable. Please retry.", 503, "unavailable", 10);
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  if (reason.retry) {
    headers.set("Retry-After", String(reason.retry));
    headers.set("RateLimit-Reset", String(reason.retry));
  }
  if (reason.limit !== undefined) {
    headers.set("RateLimit-Limit", String(reason.limit));
    headers.set("RateLimit-Remaining", "0");
  }
  return Response.json({ error: reason.message, code: reason.code }, { status: reason.status, headers });
}
