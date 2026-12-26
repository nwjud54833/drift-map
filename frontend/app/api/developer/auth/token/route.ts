import { z } from "zod";
import { ipKey, publicLimit } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { readJsonBody } from "@/lib/server/api";
import { correlationId, developerError, developerJson, requireJsonHeader } from "@/lib/developer/identity-auth";
import { TOKEN_POLICY } from "@/lib/developer/identity-policy";
import {
  exchangePkceAuthorizationCode,
  pollDeviceToken,
  rotateRefreshToken,
} from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

const authCodeGrantSchema = z
  .object({
    grant_type: z.literal("authorization_code"),
    code: z.string().min(16).max(256),
    code_verifier: z.string().min(43).max(128),
    redirect_uri: z.string().min(1).max(256),
    client_id: z.enum(["cli", "vscode"]).optional(),
  })
  .strict();

const deviceGrantSchema = z
  .object({
    grant_type: z.literal("urn:ietf:params:oauth:grant-type:device_code"),
    device_code: z.string().min(16).max(256),
  })
  .strict();

const refreshGrantSchema = z
  .object({
    grant_type: z.literal("refresh_token"),
    refresh_token: z.string().min(16).max(256),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = correlationId(request);
  const ctError = requireJsonHeader(request, requestId);
  if (ctError) return ctError;
  try {
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    await publicLimit("dev-token-ip:" + ipKey(request), 60, 60);

    const authCode = authCodeGrantSchema.safeParse(body);
    if (authCode.success) {
      const tokens = await exchangePkceAuthorizationCode({
        code: authCode.data.code,
        codeVerifier: authCode.data.code_verifier,
        redirectUri: authCode.data.redirect_uri,
        clientKind: authCode.data.client_id,
      });
      return developerJson(tokens, 200, requestId);
    }

    const device = deviceGrantSchema.safeParse(body);
    if (device.success) {
      const tokens = await pollDeviceToken(device.data.device_code);
      return developerJson(tokens, 200, requestId);
    }

    const refresh = refreshGrantSchema.safeParse(body);
    if (refresh.success) {
      const tokens = await rotateRefreshToken(refresh.data.refresh_token);
      return developerJson(tokens, 200, requestId);
    }

    return developerError(
      new Denied("Unsupported grant_type or invalid token parameters.", 400, "invalid_request"),
      requestId,
    );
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
