import { NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody, requireAuthenticatedUser } from "@/lib/server/api";
import { BadRequestError } from "@/lib/server/errors";
import { withApiHandler } from "@/lib/server/http";
import { deleteUserAccount, getUserAccountSummary } from "@/lib/server/services/user-service";

export const dynamic = "force-dynamic";

const deleteSchema = z.object({ confirm: z.literal("DELETE") }).strict();

export const GET = withApiHandler({ route: "/api/v1/user" }, async () => {
  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult.response;
  const user = await getUserAccountSummary(authResult.userId);
  return NextResponse.json({ user }, { headers: { Vary: "Cookie" } });
});

export const DELETE = withApiHandler(
  { route: "/api/v1/user", enforceSameOrigin: true, requireJson: true },
  async (request, ctx) => {
    const authResult = await requireAuthenticatedUser();
    if (!authResult.ok) return authResult.response;
    const parsed = deleteSchema.safeParse(await readJsonBody(request, 1024));
    if (!parsed.success) {
      throw new BadRequestError('Provide { "confirm": "DELETE" } to permanently delete your account.');
    }
    await deleteUserAccount(authResult.userId, ctx.ipAddress);
    return new NextResponse(null, { status: 204 });
  },
);
