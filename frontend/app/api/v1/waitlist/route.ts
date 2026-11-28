import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { getAdminEmails } from "@/lib/server/config";
import { ForbiddenError, isAppError, ServiceUnavailableError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";

export const dynamic = "force-dynamic";

/** Admin-only aggregate; waitlist PII is never returned by this endpoint. */
export const GET = withApiHandler({ route: "/api/v1/waitlist" }, async () => {
  try {
    const session = await auth();
    const email = session?.user?.email?.trim().toLowerCase();
    if (!email || !getAdminEmails().includes(email)) {
      throw new ForbiddenError("Admin access is required.");
    }

    const count = await prisma.earlyAccessRequest.count();
    return NextResponse.json({ waitlist: { count } }, { headers: { Vary: "Cookie" } });
  } catch (error) {
    if (isAppError(error)) throw error;
    throw new ServiceUnavailableError("Unable to read waitlist summary.");
  }
});
