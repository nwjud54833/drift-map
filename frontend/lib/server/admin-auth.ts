import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";

function getAdminEmails(): string[] {
  return (process.env.DRIFTMAP_ADMIN_EMAILS ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Enforces an authenticated Auth.js session, allowlist membership in
 * `DRIFTMAP_ADMIN_EMAILS`, and a verified user email record in Prisma.
 */
export async function requireVerifiedAdmin(): Promise<
  { ok: true; userId: string; email: string } | { ok: false; response: NextResponse }
> {
  const session = await auth();
  const userId = session?.user?.id;
  const sessionEmail = session?.user?.email?.trim().toLowerCase();
  if (!session?.user || (!userId && !sessionEmail)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sign in is required." }, { status: 401, headers: { "Cache-Control": "no-store" } }),
    };
  }

  const allowlist = getAdminEmails();
  if (!sessionEmail || !allowlist.includes(sessionEmail)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Admin access is required." }, { status: 403, headers: { "Cache-Control": "no-store" } }),
    };
  }

  const user = await prisma.user.findUnique({
    where: userId ? { id: userId } : { email: sessionEmail },
    select: { id: true, email: true, emailVerified: true },
  });
  const verifiedEmail = user?.email?.trim().toLowerCase();
  if (!user || user.emailVerified === null || !verifiedEmail || !allowlist.includes(verifiedEmail)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Admin access is required." }, { status: 403, headers: { "Cache-Control": "no-store" } }),
    };
  }

  return { ok: true, userId: user.id, email: verifiedEmail };
}
