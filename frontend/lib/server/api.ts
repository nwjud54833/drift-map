import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { isJsonRequest } from "./media-type";

export const MAX_API_BODY_BYTES = 4 * 1024 * 1024;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export async function authenticatedUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

export async function requireAuthenticatedUser(): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  try {
    const userId = await authenticatedUserId();
    return userId
      ? { ok: true, userId }
      : { ok: false, response: apiError("Sign in is required.", 401) };
  } catch {
    return { ok: false, response: apiError("Unable to verify your session.", 500) };
  }
}

export function apiError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export function hasRequestBody(request: Request): boolean {
  const rawLength = request.headers.get("content-length");
  return (rawLength !== null && rawLength !== "0") || request.body !== null;
}

export function requireSameOrigin(request: Request): NextResponse | null {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
    return apiError("Cross-origin requests are not accepted.", 403);
  }
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      const originValue = new URL(origin).origin;
      const allowedOrigins = new Set<string>([new URL(request.url).origin]);
      for (const candidate of [process.env.AUTH_URL, process.env.NEXTAUTH_URL]) {
        if (candidate?.trim()) {
          try {
            allowedOrigins.add(new URL(candidate.trim()).origin);
          } catch {
            /* ignore malformed env URL */
          }
        }
      }
      if (!allowedOrigins.has(originValue)) {
        return apiError("Cross-origin requests are not accepted.", 403);
      }
    } catch {
      return apiError("Invalid request origin.", 403);
    }
  }
  return null;
}

export function requireJsonContentType(request: Request): NextResponse | null {
  if (!isJsonRequest(request)) {
    return apiError("Content-Type must be application/json.", 415);
  }
  return null;
}

export async function requireAuthenticatedMutation(
  request: Request,
  options: { expectJsonBody?: boolean } = {},
): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  const originError = requireSameOrigin(request);
  if (originError) return { ok: false, response: originError };

  const authResult = await requireAuthenticatedUser();
  if (!authResult.ok) return authResult;

  if (options.expectJsonBody) {
    const contentTypeError = requireJsonContentType(request);
    if (contentTypeError) return { ok: false, response: contentTypeError };
  }

  return authResult;
}

export async function readJsonBody(request: Request, maxBytes = MAX_API_BODY_BYTES): Promise<unknown> {
  const raw = await readBoundedText(request, maxBytes);
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new SyntaxError("Request body must be valid JSON.");
  }
}

export async function readBoundedText(request: Request, maxBytes:number) {
  const rawContentLength = request.headers.get("content-length");
  const contentLength = rawContentLength === null ? null : Number(rawContentLength);
  if (contentLength !== null && (!Number.isSafeInteger(contentLength) || contentLength < 0)) {
    throw new SyntaxError("Request body has an invalid content length.");
  }
  if (contentLength !== null && contentLength > maxBytes) {
    throw new RangeError("Request body is too large.");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError("Request body must be valid JSON.");
  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maxBytes) {
        await reader.cancel();
        throw new RangeError("Request body is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(byteLength);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8",{fatal:true}).decode(bytes);
}
