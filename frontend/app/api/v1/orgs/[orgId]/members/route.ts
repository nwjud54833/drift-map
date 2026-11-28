import { NextResponse } from "next/server";
import { z } from "zod";
import { isUuid, readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { memberUpsertSchema } from "@/lib/server/contracts";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import {
  listOrganizationMembers,
  removeOrganizationMember,
  upsertOrganizationMember,
} from "@/lib/server/services/organization-service";

type Context = { params: Promise<{ orgId: string }> };

export const GET = withApiHandler({ route: "/api/v1/orgs/[orgId]/members" }, async (_request, _ctx, context: Context) => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const { orgId } = await context.params;
  if (!isUuid(orgId)) throw new BadRequestError("Invalid organization ID.");
  const members = await listOrganizationMembers(authResult.userId, orgId);
  return NextResponse.json({ members });
});

export const POST = withApiHandler(
  { route: "/api/v1/orgs/[orgId]/members", enforceSameOrigin: true, requireJson: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { orgId } = await context.params;
    if (!isUuid(orgId)) throw new BadRequestError("Invalid organization ID.");
    const parsed = memberUpsertSchema.safeParse(await readJsonBody(request));
    if (!parsed.success) throw new BadRequestError("Provide a valid member email and role.");
    const member = await upsertOrganizationMember(authResult.userId, orgId, parsed.data, ctx.ipAddress);
    return NextResponse.json({ member }, { status: 201 });
  },
);

export const DELETE = withApiHandler(
  { route: "/api/v1/orgs/[orgId]/members", enforceSameOrigin: true },
  async (request, ctx, context: Context) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const { orgId } = await context.params;
    if (!isUuid(orgId)) throw new BadRequestError("Invalid organization ID.");

    const url = new URL(request.url);
    const queryUserId = url.searchParams.get("userId")?.trim();
    let targetUserId = queryUserId;
    if (!targetUserId && request.body) {
      const parsed = z.object({ userId: z.string().min(1) }).strict().safeParse(await readJsonBody(request));
      if (parsed.success) targetUserId = parsed.data.userId;
    }
    if (!targetUserId) throw new BadRequestError("Specify userId to remove.");

    await removeOrganizationMember(authResult.userId, orgId, targetUserId, ctx.ipAddress);
    return new NextResponse(null, { status: 204 });
  },
);
