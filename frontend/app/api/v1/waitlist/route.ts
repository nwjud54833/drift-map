import { adminRead } from "@/lib/saas/admin-read";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { requireVerifiedAdmin } from "@/lib/server/admin-auth";

export const dynamic = "force-dynamic";

/** Admin-only aggregate; waitlist PII is never returned by this endpoint. */
export async function GET() {
  try {
    const admin = await requireVerifiedAdmin();
    if (!admin.ok) return admin.response;
    const denied = await adminRead(admin.userId, "waitlist_count", "aggregate");
    if (denied) return denied;

    const count = await prisma.earlyAccessRequest.count();
    return NextResponse.json(
      { waitlist: { count } },
      { headers: { "Cache-Control": "no-store", Vary: "Cookie" } },
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to read waitlist summary." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
