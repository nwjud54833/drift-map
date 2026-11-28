import { NextResponse } from "next/server";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { organizationUpdateSchema } from "@/lib/server/contracts";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { deleteOrganization, getOrganizationDetail, updateOrganization } from "@/lib/server/services/organization-service";

type Context = { params: Promise<{ orgId: string }> };

export const GET = withApiHandler({ route: "/api/v1/orgs/[orgId]" }, async (_request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { orgId } = await context.params;
  if (!isUuid(orgId)) throw new BadRequestError("Invalid organization ID.");
  const organization = await getOrganizationDetail(authResult.userId, orgId);
  return NextResponse.json({ organization });
});

export const PATCH = withApiHandler(
  { route: "/api/v1/orgs/[orgId]", enforceSameOrigin: true, requireJson: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { orgId } = await context.params;
    if (!isUuid(orgId)) throw new BadRequestError("Invalid organization ID.");
    const parsed = organizationUpdateSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Invalid organization update.");
    const organization = await updateOrganization(authResult.userId, orgId, parsed.data, ctx.ipAddress);
    return NextResponse.json({ organization });
  },
);

export const DELETE = withApiHandler(
  { route: "/api/v1/orgs/[orgId]", enforceSameOrigin: true },
  async (_request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { orgId } = await context.params;
    if (!isUuid(orgId)) throw new BadRequestError("Invalid organization ID.");
    await deleteOrganization(authResult.userId, orgId, ctx.ipAddress);
    return new NextResponse(null, { status: 204 });
  },
);
