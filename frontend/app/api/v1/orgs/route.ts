import { NextResponse } from "next/server";
import { readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { organizationCreateSchema } from "@/lib/server/contracts";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { enforceRateLimit } from "@/lib/server/rate-limit";
import { createOrganization, listOrganizations } from "@/lib/server/services/organization-service";

export const GET = withApiHandler({ route: "/api/v1/orgs" }, async () => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const organizations = await listOrganizations(authResult.userId);
  return NextResponse.json({ organizations });
});

export const POST = withApiHandler(
  { route: "/api/v1/orgs", enforceSameOrigin: true, requireJson: true },
  async (request, ctx) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    await enforceRateLimit({ key: `orgs:create:${authResult.userId}`, limit: 20, windowSeconds: 3600 });

    const parsed = organizationCreateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid organization payload.");
    const organization = await createOrganization(authResult.userId, parsed.data, ctx.ipAddress);
    return NextResponse.json({ organization }, { status: 201 });
  },
);
