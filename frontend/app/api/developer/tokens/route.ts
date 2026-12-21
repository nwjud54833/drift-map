import { z } from "zod";
import { inTransaction, publicLimit } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { readJsonBody } from "@/lib/server/api";
import {
  developerError,
  developerJson,
  requireBrowserSession,
  requireJsonHeader,
} from "@/lib/developer/identity-auth";
import { DEVELOPER_SCOPES, TOKEN_POLICY } from "@/lib/developer/identity-policy";
import {
  createPersonalAccessToken,
  revokePersonalAccessToken,
  rotatePersonalAccessToken,
} from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

const createSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    scopes: z.array(z.enum(DEVELOPER_SCOPES)).min(1).max(DEVELOPER_SCOPES.length),
    workspaceId: z.string().uuid().nullable().optional(),
    expiresInDays: z.number().int().min(1).max(TOKEN_POLICY.patMaxTtlDays).default(TOKEN_POLICY.patDefaultTtlDays),
  })
  .strict();

const idSchema = z.object({ tokenId: z.string().uuid() }).strict();

export async function GET(request: Request) {
  const session = await requireBrowserSession(request, false);
  if (!session.ok) return session.response;

  try {
    await publicLimit("dev-tokens-read:" + session.userId, 60, 60);
    const tokens = await inTransaction((tx) =>
      tx.personalAccessToken.findMany({
        where: { userId: session.userId },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          name: true,
          tokenPrefix: true,
          scopes: true,
          workspaceId: true,
          createdAt: true,
          lastUsedAt: true,
          expiresAt: true,
          revokedAt: true,
          revocationReason: true,
          workspace: { select: { name: true } },
        },
      }),
    );
    return developerJson(
      {
        tokens: tokens.map((t) => ({
          id: t.id,
          name: t.name,
          tokenPrefix: t.tokenPrefix,
          scopes: t.scopes,
          workspaceId: t.workspaceId,
          workspaceName: t.workspace?.name ?? null,
          createdAt: t.createdAt.toISOString(),
          lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
          expiresAt: t.expiresAt.toISOString(),
          revokedAt: t.revokedAt?.toISOString() ?? null,
          revocationReason: t.revocationReason,
        })),
      },
      200,
      session.requestId,
    );
  } catch (error) {
    return developerError(error, session.requestId);
  }
}

export async function POST(request: Request) {
  const session = await requireBrowserSession(request, true);
  if (!session.ok) return session.response;
  const ctError = requireJsonHeader(request, session.requestId);
  if (ctError) return ctError;

  try {
    await publicLimit("dev-tokens-write:" + session.userId, 20, 60);
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    const parsed = createSchema.safeParse(body);
    if (!parsed.success) {
      return developerError(new Denied("Invalid personal access token request.", 400, "invalid_request"), session.requestId);
    }
    const created = await createPersonalAccessToken({
      userId: session.userId,
      name: parsed.data.name,
      scopes: parsed.data.scopes,
      workspaceId: parsed.data.workspaceId ?? null,
      expiresInDays: parsed.data.expiresInDays,
    });
    return developerJson(created, 201, session.requestId);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return developerError(new Denied("Invalid JSON body.", 400, "invalid_request"), session.requestId);
    }
    if (error instanceof RangeError) {
      return developerError(new Denied("Request body is too large.", 413, "invalid_request"), session.requestId);
    }
    return developerError(error, session.requestId);
  }
}

export async function PATCH(request: Request) {
  const session = await requireBrowserSession(request, true);
  if (!session.ok) return session.response;
  const ctError = requireJsonHeader(request, session.requestId);
  if (ctError) return ctError;

  try {
    await publicLimit("dev-tokens-write:" + session.userId, 20, 60);
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    const parsed = idSchema.safeParse(body);
    if (!parsed.success) {
      return developerError(new Denied("Invalid token ID.", 400, "invalid_request"), session.requestId);
    }
    const rotated = await rotatePersonalAccessToken(session.userId, parsed.data.tokenId);
    return developerJson(rotated, 200, session.requestId);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return developerError(new Denied("Invalid JSON body.", 400, "invalid_request"), session.requestId);
    }
    if (error instanceof RangeError) {
      return developerError(new Denied("Request body is too large.", 413, "invalid_request"), session.requestId);
    }
    return developerError(error, session.requestId);
  }
}

export async function DELETE(request: Request) {
  const session = await requireBrowserSession(request, true);
  if (!session.ok) return session.response;
  const ctError = requireJsonHeader(request, session.requestId);
  if (ctError) return ctError;

  try {
    await publicLimit("dev-tokens-revoke:" + session.userId, 30, 60);
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    const parsed = idSchema.safeParse(body);
    if (!parsed.success) {
      return developerError(new Denied("Invalid token ID.", 400, "invalid_request"), session.requestId);
    }
    const result = await revokePersonalAccessToken(session.userId, parsed.data.tokenId);
    return developerJson(result, 200, session.requestId);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return developerError(new Denied("Invalid JSON body.", 400, "invalid_request"), session.requestId);
    }
    if (error instanceof RangeError) {
      return developerError(new Denied("Request body is too large.", 413, "invalid_request"), session.requestId);
    }
    return developerError(error, session.requestId);
  }
}
