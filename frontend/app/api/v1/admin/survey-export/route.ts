import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { getAdminEmails } from "@/lib/server/config";
import { ForbiddenError, isAppError, ServiceUnavailableError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";

export const dynamic = "force-dynamic";

function counts(rows: { [key: string]: unknown; _count: { _all: number } }[], key: string) {
  return Object.fromEntries(rows.map((row) => [String(row[key]), row._count._all]));
}

export const GET = withApiHandler({ route: "/api/v1/admin/survey-export" }, async () => {
  try {
    const session = await auth();
    const email = session?.user?.email?.trim().toLowerCase();
    if (!email || !getAdminEmails().includes(email)) {
      throw new ForbiddenError("Admin access is required.");
    }

    const [totalResponses, companySizes, apiTypes, cicdTools] = await Promise.all([
      prisma.userProfile.count(),
      prisma.userProfile.groupBy({ by: ["companySize"], _count: { _all: true } }),
      prisma.userProfile.groupBy({ by: ["primaryApiType"], _count: { _all: true } }),
      prisma.userProfile.groupBy({ by: ["cicdTool"], _count: { _all: true } }),
    ]);
    return NextResponse.json(
      {
        generatedAt: new Date().toISOString(),
        totalResponses,
        companySize: counts(companySizes, "companySize"),
        primaryApiType: counts(apiTypes, "primaryApiType"),
        cicdTool: counts(cicdTools, "cicdTool"),
      },
      { headers: { Vary: "Cookie" } },
    );
  } catch (error) {
    if (isAppError(error)) throw error;
    throw new ServiceUnavailableError("Unable to export survey metrics.");
  }
});
