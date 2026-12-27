import { z } from "zod";
import { ipKey, publicLimit } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { hasRequestBody, readJsonBody } from "@/lib/server/api";
import {
  correlationId,
  developerError,
  developerJson,
  extractBearerToken,
} from "@/lib/developer/identity-auth";
import { TOKEN_POLICY } from "@/lib/developer/identity-policy";
import { revokeDeveloperCredential } from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

const revokeSchema = z
  .object({
    token: z.string().min(16).max(256).optional(),
    reason: z.enum(["logout", "user_revoked"]).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = correlationId(request);
  try {
    let token = extractBearerToken(request);
    let reason = "logout";

    if (hasRequestBody(request)) {
      const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
      const parsed = revokeSchema.safeParse(body);
      if (!parsed.success) {
        return developerError(new Denied("Invalid revocation request.", 400, "invalid_request"), requestId);
      }
      if (parsed.data.token) token = parsed.data.token;
      if (parsed.data.reason) reason = parsed.data.reason;
    }

    if (!token) {
      return developerError(new Denied("Token is required.", 400, "invalid_request"), requestId);
    }
    await publicLimit("dev-revoke-ip:" + ipKey(request), 60, 60);
    await revokeDeveloperCredential(token, reason);
    // RFC 7009: return 200 uniformly so revocation never acts as a token-existence oracle.
    return developerJson({ revoked: true }, 200, requestId);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return developerError(new Denied("Invalid JSON body.", 400, "invalid_request"), requestId);
    }
    if (error instanceof RangeError) {
      return developerError(new Denied("Request body is too large.", 413, "invalid_request"), requestId);
    }
    return developerError(error, requestId);
  }
}
