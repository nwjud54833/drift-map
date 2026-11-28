import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, isAppError, ServiceUnavailableError } from "@/lib/server/errors";
import { readJsonBody, withApiHandler } from "@/lib/server/http";
import { enforceRateLimit, rateLimitKey } from "@/lib/server/rate-limit";

const MAX_BODY_BYTES = 2 * 1024;
const requestSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).email(),
  githubOrg: z.preprocess(
    (value) => typeof value === "string" && value.trim() === "" ? undefined : value,
    z.string().trim().max(39).regex(/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/).optional(),
  ),
  repositoryCount: z.preprocess(
    (value) => value === "" || value === null ? undefined : value,
    z.number().int().min(1).max(100_000).optional(),
  ),
}).strict();

export const POST = withApiHandler(
  { route: "/api/early-access", enforceSameOrigin: true, requireJson: true },
  async (request, ctx) => {
    await enforceRateLimit({
      key: `early-access:ip:${rateLimitKey(ctx.ipAddress)}`,
      limit: 10,
      windowSeconds: 3600,
    });

    const body = await readJsonBody(request, MAX_BODY_BYTES);
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestError("Enter a valid email and optional GitHub organization and repository count.");
    }

    await enforceRateLimit({
      key: `early-access:email:${rateLimitKey(parsed.data.email)}`,
      limit: 3,
      windowSeconds: 3600,
    });

    try {
      await prisma.earlyAccessRequest.upsert({
        where: { email: parsed.data.email },
        create: {
          email: parsed.data.email,
          ...(parsed.data.githubOrg ? { githubOrg: parsed.data.githubOrg } : {}),
          ...(parsed.data.repositoryCount ? { repositoryCount: parsed.data.repositoryCount } : {}),
        },
        update: {
          ...(parsed.data.githubOrg ? { githubOrg: parsed.data.githubOrg } : {}),
          ...(parsed.data.repositoryCount ? { repositoryCount: parsed.data.repositoryCount } : {}),
        },
        select: { id: true },
      });
      return NextResponse.json({ status: "accepted" }, { status: 202 });
    } catch (error) {
      if (isAppError(error)) throw error;
      throw new ServiceUnavailableError("Early access requests are temporarily unavailable. Try again later.");
    }
  },
);
