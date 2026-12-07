import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isAdminEmail, normalizeEmail } from "@/lib/admin/access";
import { prisma } from "@/lib/db/prisma";

/**
 * Enforces an authenticated Auth.js session, allowlist membership in
 * `DRIFTMAP_ADMIN_EMAILS`, and a verified user email record in Prisma that matches
 * the normalized session email displayed to the user.
 */
export async function requireVerifiedAdmin(): Promise<
  { ok: true; userId: string; email: string } | { ok: false; response: NextResponse }
> {
  const session = await auth();
  const userId = session?.user?.id;
  const sessionEmail = normalizeEmail(session?.user?.email);
  if (!session?.user || (!userId && !sessionEmail)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Sign in is required." }, { status: 401, headers: { "Cache-Control": "no-store" } }),
    };
  }

  if (!sessionEmail || !isAdminEmail(sessionEmail)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Admin access is required." }, { status: 403, headers: { "Cache-Control": "no-store" } }),
    };
  }

  const user = await prisma.user.findUnique({
    where: userId ? { id: userId } : { email: sessionEmail },
    select: { id: true, email: true, emailVerified: true },
  });
  const verifiedEmail = normalizeEmail(user?.email);
  if (
    !user ||
    user.emailVerified === null ||
    !verifiedEmail ||
    verifiedEmail !== sessionEmail ||
    !isAdminEmail(verifiedEmail)
  ) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Admin access is required." }, { status: 403, headers: { "Cache-Control": "no-store" } }),
    };
  }

  return { ok: true, userId: user.id, email: sessionEmail };
}
