import { adminRead } from "@/lib/saas/admin-read";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/access";
import { prisma } from "@/lib/db/prisma";
import { readJsonBody, requireJsonContentType, requireSameOrigin } from "@/lib/server/api";

export const dynamic = "force-dynamic";

const revealBodySchema = z
  .object({
    targetType: z.enum(["user", "earlyAccess"]),
    id: z.string().trim().min(1).max(128),
  })
  .strict();

export async function POST(request: Request) {
  const admin = await requireAdmin({ api: true });
  if (!admin.ok) return admin.response;

  const originError = requireSameOrigin(request);
  if (originError) return originError;

  const contentTypeError = requireJsonContentType(request);
  if (contentTypeError) return contentTypeError;

  let rawBody: unknown;
  try {
    rawBody = await readJsonBody(request, 8 * 1024);
  } catch {
    return NextResponse.json(
      { error: "Request body must be valid JSON." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = revealBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid targetType and id." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const denied = await adminRead(admin.userId, "email_reveal", parsed.data.id);
  if (denied) return denied;
  try {
    const { targetType, id } = parsed.data;
    const record =
      targetType === "user"
        ? await prisma.user.findUnique({ where: { id }, select: { email: true } })
        : await prisma.earlyAccessRequest.findUnique({ where: { id }, select: { email: true } });

    if (!record?.email) {
      return NextResponse.json({ error: "Not found." }, { status: 404, headers: { "Cache-Control": "no-store" } });
    }

    console.info(
      JSON.stringify({
        event: "admin.email_reveal",
        actorId: admin.userId,
        targetType,
        targetId: id,
        timestamp: new Date().toISOString(),
      }),
    );

    return NextResponse.json(
      { email: record.email },
      { headers: { "Cache-Control": "no-store", Vary: "Cookie" } },
    );
  } catch (error) {
    const errorClass = error instanceof Error ? error.constructor.name : "Error";
    console.error(`admin.email_reveal failed (${errorClass})`);
    return NextResponse.json(
      { error: "Unable to reveal email." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }
}
