import { z } from "zod";
import { ipKey, publicLimit } from "@/lib/saas/ledger";
import { Denied } from "@/lib/saas/policy";
import { isUuid, readJsonBody } from "@/lib/server/api";
import { developerError, developerJson, requireBrowserSession, requireJsonHeader } from "@/lib/developer/identity-auth";
import {
  DEVELOPER_SCOPES,
  TOKEN_POLICY,
  isAllowedRedirectUri,
  isDeveloperClientKind,
  isValidCodeChallenge,
  normalizeScopes,
} from "@/lib/developer/identity-policy";
import {
  decideDeviceAuthorization,
  issuePkceAuthorizationCode,
  lookupDeviceRequest,
} from "@/lib/developer/identity-service";

export const dynamic = "force-dynamic";

const pkceSchema = z
  .object({
    mode: z.literal("pkce").default("pkce"),
    decision: z.enum(["approve", "deny"]),
    clientKind: z.enum(["cli", "vscode"]),
    redirectUri: z.string().min(1).max(256),
    codeChallenge: z.string().min(43).max(128),
    codeChallengeMethod: z.literal("S256"),
    state: z.string().min(16).max(256),
    scopes: z.array(z.enum(DEVELOPER_SCOPES)).min(1).max(DEVELOPER_SCOPES.length),
    workspaceId: z.string().uuid().nullable().optional(),
    deviceLabel: z.string().max(80).optional(),
    platform: z.string().max(40).optional(),
  })
  .strict();

const deviceSchema = z
  .object({
    mode: z.literal("device"),
    decision: z.enum(["approve", "deny"]),
    userCode: z.string().min(8).max(16),
    workspaceId: z.string().uuid().nullable().optional(),
  })
  .strict();

export async function GET(request: Request) {
  const session = await requireBrowserSession(request, false);
  if (!session.ok) return session.response;
  try {
    await publicLimit("dev-device-lookup:" + session.userId, 10, 60);
    await publicLimit("dev-device-lookup-ip:" + ipKey(request), 30, 60);
    const userCode = new URL(request.url).searchParams.get("user_code") ?? "";
    const info = await lookupDeviceRequest(userCode);
    if (!info) {
      return developerError(new Denied("Device code is invalid or expired.", 404, "not_found"), session.requestId);
    }
    return developerJson({ request: info }, 200, session.requestId);
  } catch (error) {
    return developerError(error, session.requestId);
  }
}

export async function POST(request: Request) {
  const session = await requireBrowserSession(request, true);
  if (!session.ok) return session.response;
  const ctError = requireJsonHeader(request, session.requestId);
  if (ctError) return ctError;

  let raw: unknown;
  try {
    raw = await readJsonBody(request, TOKEN_POLICY.maxAuthBodyBytes);
  } catch (error) {
    return developerError(
      new Denied(
        error instanceof RangeError ? "Request body is too large." : "Invalid JSON body.",
        error instanceof RangeError ? 413 : 400,
        "invalid_request",
      ),
      session.requestId,
    );
  }

  try {
    await publicLimit("dev-authorize:" + session.userId, 30, 60);

    const asDevice = deviceSchema.safeParse(raw);
    if (asDevice.success) {
      const result = await decideDeviceAuthorization({
        userId: session.userId,
        userCodeRaw: asDevice.data.userCode,
        decision: asDevice.data.decision,
        workspaceId: asDevice.data.workspaceId ?? null,
      });
      return developerJson(result, 200, session.requestId);
    }

    const asPkce = pkceSchema.safeParse(raw);
    if (!asPkce.success) {
      return developerError(new Denied("Invalid authorization request.", 400, "invalid_request"), session.requestId);
    }
    const data = asPkce.data;
    if (!isDeveloperClientKind(data.clientKind) || !isAllowedRedirectUri(data.redirectUri, data.clientKind)) {
      return developerError(new Denied("Invalid redirect URI.", 400, "invalid_redirect_uri"), session.requestId);
    }
    if (!isValidCodeChallenge(data.codeChallenge)) {
      return developerError(new Denied("Invalid PKCE code challenge.", 400, "invalid_request"), session.requestId);
    }
    const scopes = normalizeScopes(data.scopes);
    if (!scopes) {
      return developerError(new Denied("Invalid scopes requested.", 400, "invalid_scope"), session.requestId);
    }
    if (data.workspaceId && !isUuid(data.workspaceId)) {
      return developerError(new Denied("Invalid workspace ID.", 400, "invalid_request"), session.requestId);
    }

    const redirect = new URL(data.redirectUri);
    if (data.decision === "deny") {
      redirect.searchParams.set("error", "access_denied");
      redirect.searchParams.set("state", data.state);
      return developerJson({ redirectTo: redirect.toString() }, 200, session.requestId);
    }

    const { code, expiresIn } = await issuePkceAuthorizationCode({
      userId: session.userId,
      clientKind: data.clientKind,
      redirectUri: data.redirectUri,
      codeChallenge: data.codeChallenge,
      state: data.state,
      scopes,
      workspaceId: data.workspaceId ?? null,
      deviceLabel: data.deviceLabel,
      platform: data.platform,
    });
    redirect.searchParams.set("code", code);
    redirect.searchParams.set("state", data.state);
    return developerJson({ redirectTo: redirect.toString(), expiresIn }, 200, session.requestId);
  } catch (error) {
    return developerError(error, session.requestId);
  }
}
