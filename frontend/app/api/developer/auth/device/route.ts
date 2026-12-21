import { z } from "zod";
import { ipKey, publicLimit } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { readJsonBody } from "@/lib/server/api";
import { correlationId, developerError, developerJson, requireJsonHeader } from "@/lib/developer/identity-auth";
import {
  DEFAULT_INTERACTIVE_SCOPES,
  DEVELOPER_SCOPES,
  TOKEN_POLICY,
  normalizeScopes,
} from "@/lib/developer/identity-policy";
import { startDeviceAuthorization } from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

const deviceStartSchema = z
  .object({
    client_id: z.enum(["cli", "vscode"]).default("cli"),
    scope: z.string().max(512).optional(),
    device_label: z.string().max(80).optional(),
    platform: z.string().max(40).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const requestId = correlationId(request);
  const ctError = requireJsonHeader(request, requestId);
  if (ctError) return ctError;
  try {
    const body = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
    await publicLimit("dev-device-start-ip:" + ipKey(request), 20, 60);
    const parsed = deviceStartSchema.safeParse(body);
    if (!parsed.success) {
      return developerError(new Denied("Invalid device authorization request.", 400, "invalid_request"), requestId);
    }

    const scopes = parsed.data.scope
      ? normalizeScopes(parsed.data.scope.trim().split(/[\s,]+/).filter(Boolean))
      : [...DEFAULT_INTERACTIVE_SCOPES];
    if (!scopes || scopes.some((s) => !DEVELOPER_SCOPES.includes(s))) {
      return developerError(new Denied("Invalid scopes requested.", 400, "invalid_scope"), requestId);
    }

    const parsedUrl = new URL(request.url);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      return developerError(new Denied("Invalid request origin.", 400, "invalid_request"), requestId);
    }
    const origin = parsedUrl.origin;
    const response = await startDeviceAuthorization({
      clientKind: parsed.data.client_id,
      scopes,
      deviceLabel: parsed.data.device_label,
      platform: parsed.data.platform,
      baseUrl: origin,
    });
    return developerJson(response, 200, requestId);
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
