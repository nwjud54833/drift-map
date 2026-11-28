import { NextResponse } from "next/server";
import { BadRequestError, ForbiddenError, isAppError, UnsupportedMediaTypeError } from "./errors";
import { logger } from "./logger";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

export interface ApiRequestContext {
  requestId: string;
  ipAddress: string;
}

export interface ApiHandlerOptions {
  route: string;
  defaultCacheControl?: string;
  requireJson?: boolean;
  enforceSameOrigin?: boolean;
}

export const MAX_API_BODY_BYTES = 4 * 1024 * 1024;

export async function readJsonBody(request: Request, maxBytes = MAX_API_BODY_BYTES): Promise<unknown> {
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
  const raw = new TextDecoder().decode(bytes);
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new SyntaxError("Request body must be valid JSON.");
  }
}

export function getRequestId(request?: Request): string {
  const incoming = request?.headers?.get("x-request-id")?.trim();
  if (incoming && REQUEST_ID_PATTERN.test(incoming)) return incoming;
  return crypto.randomUUID();
}

export function getClientIp(request?: Request): string {
  if (!request?.headers) return "unknown";
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return (forwarded?.at(-1) || "unknown").slice(0, 64);
}

export function assertSameOriginIfBrowser(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  let parsedOrigin: string;
  let requestOrigin: string;
  try {
    parsedOrigin = new URL(origin).origin;
    requestOrigin = new URL(request.url).origin;
  } catch {
    throw new ForbiddenError("Invalid request origin.", "invalid_origin");
  }
  if (parsedOrigin !== requestOrigin) {
    throw new ForbiddenError("Cross-origin requests are not accepted.", "cross_origin_rejected");
  }
}

export function assertJsonContentType(request: Request): void {
  const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.startsWith("application/json")) {
    throw new UnsupportedMediaTypeError("Content-Type must be application/json.");
  }
}

export interface PaginationParams {
  cursor: string | null;
  limit: number;
}

export function parsePagination(request: Request, defaultLimit = 50, maxLimit = 100): PaginationParams {
  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor")?.trim() || null;
  if (cursor && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(cursor)) {
    throw new BadRequestError("Invalid pagination cursor.");
  }
  const rawLimit = url.searchParams.get("limit");
  if (rawLimit === null || rawLimit.trim() === "") return { cursor, limit: defaultLimit };
  const parsed = Number(rawLimit);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxLimit) {
    throw new BadRequestError(`Pagination limit must be an integer between 1 and ${maxLimit}.`);
  }
  return { cursor, limit: parsed };
}

export function nextCursorFromRows<T extends { id: string }>(rows: T[], limit: number): { items: T[]; nextCursor: string | null } {
  if (rows.length <= limit) return { items: rows, nextCursor: null };
  const items = rows.slice(0, limit);
  return { items, nextCursor: items.at(-1)?.id ?? null };
}

export function applyDefaultHeaders(response: Response, requestId: string, cacheControl = "no-store"): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Request-Id", requestId);
  if (!headers.has("Cache-Control") && cacheControl) {
    headers.set("Cache-Control", cacheControl);
  }
  return new NextResponse(response.body, { status: response.status, statusText: response.statusText, headers });
}

export type ApiRouteHandler<TArgs extends unknown[]> = TArgs extends []
  ? {
      (): Promise<Response>;
      (request: Request): Promise<Response>;
    }
  : (request: Request, ...args: TArgs) => Promise<Response>;

export function withApiHandler<TArgs extends unknown[]>(
  options: ApiHandlerOptions,
  handler: (request: Request, context: ApiRequestContext, ...args: TArgs) => Promise<Response>,
): ApiRouteHandler<TArgs> {
  const wrapped = async (request?: Request, ...args: TArgs): Promise<Response> => {
    const req = request ?? new Request("http://localhost/");
    const requestId = getRequestId(req);
    const ipAddress = getClientIp(req);
    const startedAt = Date.now();
    try {
      if (options.enforceSameOrigin) assertSameOriginIfBrowser(req);
      if (options.requireJson) assertJsonContentType(req);
      const response = await handler(req, { requestId, ipAddress }, ...args);
      const durationMs = Date.now() - startedAt;
      if (response.status >= 500 || durationMs > 1500) {
        logger.warn("api.request.completed", {
          route: options.route,
          method: req.method,
          status: response.status,
          durationMs,
          requestId,
        });
      }
      return applyDefaultHeaders(response, requestId, options.defaultCacheControl);
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      if (isAppError(error)) {
        if (error.status >= 500) {
          logger.error("api.request.failed", { route: options.route, method: req.method, status: error.status, code: error.code, durationMs, requestId, error });
        }
        return NextResponse.json(
          { error: error.message },
          {
            status: error.status,
            headers: {
              "Cache-Control": options.defaultCacheControl ?? "no-store",
              "X-Request-Id": requestId,
              ...(error.headers ?? {}),
            },
          },
        );
      }
      if (error instanceof RangeError || error instanceof SyntaxError) {
        const status = error instanceof RangeError ? 413 : 400;
        return NextResponse.json(
          { error: error.message },
          { status, headers: { "Cache-Control": "no-store", "X-Request-Id": requestId } },
        );
      }
      logger.error("api.request.unhandled", { route: options.route, method: req.method, durationMs, requestId, error });
      return NextResponse.json(
        { error: "An unexpected server error occurred." },
        { status: 500, headers: { "Cache-Control": "no-store", "X-Request-Id": requestId } },
      );
    }
  };
  return wrapped as ApiRouteHandler<TArgs>;
}
