import { notFound } from "next/navigation";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { auth } from "@/auth";
import { normalizeEmail } from "@/lib/auth/email";

export { normalizeEmail };

export interface AdminPrincipal {
  email: string;
  userId: string | null;
}

export type AdminApiAuthResult =
  | { ok: true; email: string; userId: string | null }
  | { ok: false; response: NextResponse };

/**
 * Parses `process.env.DRIFTMAP_ADMIN_EMAILS` as a trimmed, lowercased CSV list.
 * Returns an empty list when unset or empty so no user has admin access by default.
 */
export function getAdminEmails(): string[] {
  return (process.env.DRIFTMAP_ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => normalizeEmail(entry))
    .filter((entry): entry is string => entry !== null);
}

/**
 * Checks whether an email address belongs to the `DRIFTMAP_ADMIN_EMAILS` allowlist.
 * Returns false for null, undefined, or empty inputs.
 */
export function isAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  return getAdminEmails().includes(normalized);
}

/**
 * Enforces server-side admin access before any data is queried.
 * Responds as "not found" (`notFound()` for pages, `404` JSON for API routes)
 * whenever unauthenticated or not allowlisted.
 */
export async function requireAdmin(): Promise<AdminPrincipal>;
export async function requireAdmin(options: { api: true }): Promise<AdminApiAuthResult>;
export async function requireAdmin(options?: { api?: boolean }): Promise<AdminPrincipal | AdminApiAuthResult> {
  const session = await auth();
  const email = normalizeEmail(session?.user?.email);

  if (!session?.user || !email || !isAdminEmail(email)) {
    if (options?.api) {
      return {
        ok: false,
        response: NextResponse.json(
          { error: "Not found." },
          { status: 404, headers: { "Cache-Control": "no-store" } },
        ),
      };
    }
    notFound();
  }

  const userId = session.user.id ?? null;
  if (!options?.api) {
    const row = userId
      ? await prisma.adminRole.findUnique({
          where: { userId },
          select: { user: { select: { subscription: { select: { status: true, suspended: true } } } } },
        })
      : null;
    const subscription = row?.user.subscription;
    if (!subscription || subscription.suspended || subscription.status === "suspended") notFound();
  }

  if (options?.api) {
    return { ok: true, email, userId };
  }
  return { email, userId };
}
