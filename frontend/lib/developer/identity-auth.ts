import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { Denied } from "@/lib/saas/policy";
import { authenticatedUserId, requireSameOrigin } from "@/lib/server/api";
import { isJsonRequest } from "@/lib/server/media-type";
import { authenticateDeveloperToken, type DeveloperPrincipal } from "./identity-service";
import type { DeveloperScope } from "./identity-policy";

export function correlationId(request?: Request): string {
  const header = request?.headers.get("x-request-id")?.trim();
  if (header && /^[A-Za-z0-9_-]{8,64}$/.test(header)) return header;
  return randomUUID();
}

export function developerHeaders(requestId: string): Record<string, string> {
  return {
    "Cache-Control": "private, no-store",
    "Pragma": "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Request-Id": requestId,
    Vary: "Authorization, Cookie",
  };
}

export function developerJson(body: unknown, status: number, requestId: string) {
  return NextResponse.json(body, { status, headers: developerHeaders(requestId) });
}

export function developerError(error: unknown, requestId: string) {
  if (error instanceof Denied) {
    return NextResponse.json(
      { error: error.code, error_description: error.message },
      { status: error.status, headers: developerHeaders(requestId) },
    );
  }
  return NextResponse.json(
    { error: "server_error", error_description: "Unable to complete authentication request." },
    { status: 500, headers: developerHeaders(requestId) },
  );
}

/** Extracts Bearer token ONLY from the Authorization header (never query params). */
export function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get("authorization");
  if (!authHeader) return null;
  const match = /^Bearer ([A-Za-z0-9_-]{20,256})$/.exec(authHeader.trim());
  return match ? match[1] : null;
}

export async function requireDeveloperToken(
  request: Request,
  requiredScopes: readonly DeveloperScope[] = [],
): Promise<{ ok: true; principal: DeveloperPrincipal; requestId: string } | { ok: false; response: NextResponse }> {
  const requestId = correlationId(request);
  // Reject tokens sent in query parameters explicitly.
  try {
    const url = new URL(request.url);
    if (
      url.searchParams.has("access_token") ||
      url.searchParams.has("token") ||
      url.searchParams.has("refresh_token") ||
      url.searchParams.has("id_token")
    ) {
      return {
        ok: false,
        response: developerError(
          new Denied("Tokens are not accepted in query parameters.", 400, "invalid_request"),
          requestId,
        ),
      };
    }
  } catch {
    return {
      ok: false,
      response: developerError(new Denied("Invalid request URL.", 400, "invalid_request"), requestId),
    };
  }

  const token = extractBearerToken(request);
  if (!token) {
    return {
      ok: false,
      response: developerError(new Denied("Bearer token required.", 401, "unauthorized"), requestId),
    };
  }
  try {
    const principal = await authenticateDeveloperToken(token, requiredScopes);
    return { ok: true, principal, requestId };
  } catch (error) {
    return { ok: false, response: developerError(error, requestId) };
  }
}

export function requireJsonHeader(request: Request, requestId: string): NextResponse | null {
  if (!isJsonRequest(request)) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "Content-Type must be application/json." },
      { status: 415, headers: developerHeaders(requestId) },
    );
  }
  return null;
}

export async function requireBrowserSession(
  request: Request,
  mutation = false,
): Promise<{ ok: true; userId: string; requestId: string } | { ok: false; response: NextResponse }> {
  const requestId = correlationId(request);
  if (mutation) {
    const originErr = requireSameOrigin(request);
    const hasOriginOrFetchSite =
      Boolean(request.headers.get("origin")) || Boolean(request.headers.get("sec-fetch-site"));
    if (originErr || !hasOriginOrFetchSite) {
      return {
        ok: false,
        response: developerError(
          new Denied("Cross-origin or missing-origin requests are not accepted.", 403, "forbidden"),
          requestId,
        ),
      };
    }
  }
  try {
    const userId = await authenticatedUserId();
    if (!userId) {
      return {
        ok: false,
        response: developerError(new Denied("Sign in is required.", 401, "unauthorized"), requestId),
      };
    }
    return { ok: true, userId, requestId };
  } catch {
    return {
      ok: false,
      response: developerError(new Denied("Unable to verify your session.", 500, "session_error"), requestId),
    };
  }
}

export async function resolveUserOrDeveloper(
  request: Request,
  requiredScopes: readonly DeveloperScope[],
): Promise<
  | { ok: true; userId: string; restrictedWorkspaceId: string | null; via: "cookie" | "developer"; requestId: string }
  | { ok: false; response: NextResponse }
> {
  const requestId = correlationId(request);
  const authHeader = request.headers.get("authorization");
  if (authHeader !== null) {
    const authRes = await requireDeveloperToken(request, requiredScopes);
    if (!authRes.ok) return authRes;
    return {
      ok: true,
      userId: authRes.principal.userId,
      restrictedWorkspaceId: authRes.principal.workspaceRestricted ? authRes.principal.workspaceId : null,
      via: "developer",
      requestId: authRes.requestId,
    };
  }
  try {
    const userId = await authenticatedUserId();
    if (!userId) {
      return {
        ok: false,
        response: developerError(new Denied("Sign in is required.", 401, "unauthorized"), requestId),
      };
    }
    return { ok: true, userId, restrictedWorkspaceId: null, via: "cookie", requestId };
  } catch {
    return {
      ok: false,
      response: developerError(new Denied("Unable to verify your session.", 500, "session_error"), requestId),
    };
  }
}
