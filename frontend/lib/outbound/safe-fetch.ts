import { lookup as dnsLookup } from "node:dns/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { isPublicIpAddress, validateHttpsTargetUrl } from "./ip";

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type DnsResolver = (hostname: string) => Promise<ResolvedAddress[]>;

export type SafeFetchErrorCode =
  | "invalid_url"
  | "ssrf_blocked"
  | "dns_error"
  | "too_many_redirects"
  | "response_too_large"
  | "timeout"
  | "network_error";

export class SafeFetchError extends Error {
  constructor(
    readonly code: SafeFetchErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SafeFetchError";
  }
}

export interface SafeFetchOptions {
  method?: "GET" | "HEAD" | "POST";
  headers?: Record<string, string>;
  body?: string;
  maxRedirects?: number;
  maxBytes?: number;
  dnsTimeoutMs?: number;
  requestTimeoutMs?: number;
  deadlineMs?: number;
  resolve?: DnsResolver;
}

export interface SafeFetchResponse {
  status: number;
  finalUrl: string;
  headers: Record<string, string>;
  body: string;
  bytes: number;
  latencyMs: number;
  redirects: number;
}

const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-xsrf-token",
]);

function stripSensitiveHeaders(headers: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    if (!SENSITIVE_HEADER_NAMES.has(k.toLowerCase())) next[k] = v;
  }
  return next;
}

export async function defaultDnsResolver(hostname: string): Promise<ResolvedAddress[]> {
  const bare = hostname.replace(/^\[|\]$/g, "");
  const ipFamily = isIP(bare);
  if (ipFamily) return [{ address: bare, family: ipFamily }];
  return dnsLookup(bare, { all: true, verbatim: true });
}

async function resolvePublicAddresses(
  hostname: string,
  resolver: DnsResolver,
  timeoutMs: number,
): Promise<ResolvedAddress[]> {
  const bare = hostname.replace(/^\[|\]$/g, "");
  let timer: ReturnType<typeof setTimeout> | undefined;
  let addresses: ResolvedAddress[];
  try {
    addresses = await Promise.race([
      resolver(bare),
      new Promise<ResolvedAddress[]>((_, reject) => {
        timer = setTimeout(() => reject(new SafeFetchError("timeout", "DNS lookup timed out.")), timeoutMs);
      }),
    ]);
  } catch (err) {
    if (err instanceof SafeFetchError) throw err;
    throw new SafeFetchError("dns_error", "Unable to resolve target hostname.");
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!addresses.length) throw new SafeFetchError("dns_error", "Target hostname resolved to no addresses.");
  // Reject the entire hostname if ANY returned record points to a non-public address.
  if (addresses.some((entry) => !isPublicIpAddress(entry.address))) {
    throw new SafeFetchError("ssrf_blocked", "Target resolves to a private or reserved IP address.");
  }
  return addresses;
}

interface SingleHopResult {
  status: number;
  headers: Record<string, string>;
  body: string;
  bytes: number;
}

function sendPinnedHop(
  url: URL,
  method: "GET" | "HEAD" | "POST",
  headers: Record<string, string>,
  body: string | undefined,
  address: ResolvedAddress,
  maxBytes: number,
  timeoutMs: number,
): Promise<SingleHopResult> {
  return new Promise((resolve, reject) => {
    const hostname = url.hostname.replace(/^\[|\]$/g, "");
    let settled = false;
    const done = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    const requestHeaders: Record<string, string> = {
      ...headers,
      host: url.host,
      "accept-encoding": "identity",
    };
    if (body !== undefined) {
      requestHeaders["content-length"] = String(Buffer.byteLength(body, "utf8"));
    }

    const req = httpsRequest(
      url,
      {
        method,
        headers: requestHeaders,
        servername: isIP(hostname) ? undefined : hostname,
        timeout: timeoutMs,
        lookup: ((_name: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
          if (options?.all) callback(null, [{ address: address.address, family: address.family }]);
          else callback(null, address.address, address.family);
        }) as never,
      },
      (res) => {
        const responseHeaders: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) {
          if (typeof v === "string") responseHeaders[k.toLowerCase()] = v;
          else if (Array.isArray(v)) responseHeaders[k.toLowerCase()] = v.join(", ");
        }
        const status = res.statusCode ?? 0;

        // Hard fail early if Content-Length exceeds maxBytes (non-redirect GET/POST).
        const rawLen = responseHeaders["content-length"];
        if (method !== "HEAD" && status !== 304 && rawLen) {
          const declared = Number(rawLen);
          if (Number.isFinite(declared) && declared > maxBytes) {
            res.destroy();
            done(() => reject(new SafeFetchError("response_too_large", "Response exceeded maximum allowed size.")));
            return;
          }
        }

        if (method === "HEAD" || status === 204 || status === 304 || (status >= 300 && status < 400)) {
          res.destroy();
          done(() => resolve({ status, headers: responseHeaders, body: "", bytes: 0 }));
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;
        res.on("data", (chunk: Buffer) => {
          total += chunk.byteLength;
          if (total > maxBytes) {
            res.destroy();
            done(() => reject(new SafeFetchError("response_too_large", "Response exceeded maximum allowed size.")));
            return;
          }
          chunks.push(chunk);
        });
        res.on("end", () => {
          const text = chunks.length ? Buffer.concat(chunks, total).toString("utf8") : "";
          done(() => resolve({ status, headers: responseHeaders, body: text, bytes: total }));
        });
        res.on("error", () => {
          done(() => reject(new SafeFetchError("network_error", "Error reading target response.")));
        });
      },
    );

    // A socket inactivity timeout alone never expires on a trickling body.
    const timer = setTimeout(() => {
      done(() => reject(new SafeFetchError("timeout", "Target deadline exceeded.")));
      req.destroy();
    }, timeoutMs);
    req.on("timeout", () => {
      req.destroy();
      done(() => reject(new SafeFetchError("timeout", "Target request timed out.")));
    });
    req.on("error", (err) => {
      if (err instanceof SafeFetchError) done(() => reject(err));
      else done(() => reject(new SafeFetchError("network_error", "Unable to reach target endpoint.")));
    });
    if (body !== undefined) req.end(body);
    else req.end();
  });
}

/**
 * DNS-pinned, SSRF-hardened HTTPS fetch with:
 * - canonical IPv4/IPv6 validation on every hop
 * - DNS pinning with fallback across validated public addresses
 * - manual redirect validation and cross-origin credential stripping
 * - streaming response byte cap and total execution deadline
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResponse> {
  const startedAt = Date.now();
  const method = options.method ?? "GET";
  const maxRedirects = options.maxRedirects ?? (method === "POST" ? 0 : 3);
  const maxBytes = options.maxBytes ?? 2 * 1024 * 1024;
  const dnsTimeoutMs = options.dnsTimeoutMs ?? 3_000;
  const requestTimeoutMs = options.requestTimeoutMs ?? 8_000;
  const deadlineAt = startedAt + (options.deadlineMs ?? 12_000);
  const resolver = options.resolve ?? defaultDnsResolver;

  const initialUrl = validateHttpsTargetUrl(rawUrl);
  if (!initialUrl) {
    throw new SafeFetchError("invalid_url", "Target must be a public HTTPS URL on port 443.");
  }
  const originalOrigin = initialUrl.origin;

  let currentUrl = initialUrl;
  let currentHeaders = { ...(options.headers ?? {}) };
  let redirects = 0;

  while (true) {
    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      throw new SafeFetchError("timeout", "Target execution deadline exceeded.");
    }

    const addresses = await resolvePublicAddresses(
      currentUrl.hostname,
      resolver,
      Math.min(dnsTimeoutMs, remainingMs),
    );

    let lastErr: unknown;
    let hopResult: SingleHopResult | null = null;
    for (const addr of addresses.slice(0, 3)) {
      const hopRemaining = deadlineAt - Date.now();
      if (hopRemaining <= 0) throw new SafeFetchError("timeout", "Target execution deadline exceeded.");
      try {
        hopResult = await sendPinnedHop(
          currentUrl,
          method,
          currentHeaders,
          method === "POST" ? options.body : undefined,
          addr,
          maxBytes,
          Math.min(requestTimeoutMs, hopRemaining),
        );
        break;
      } catch (err) {
        lastErr = err;
        if (err instanceof SafeFetchError && (err.code === "response_too_large" || err.code === "ssrf_blocked")) {
          throw err;
        }
      }
    }
    if (!hopResult) {
      throw lastErr instanceof SafeFetchError
        ? lastErr
        : new SafeFetchError("network_error", "Unable to reach target endpoint.");
    }

    const isRedirect = hopResult.status >= 300 && hopResult.status < 400 && hopResult.headers.location;
    if (!isRedirect) {
      return {
        status: hopResult.status,
        finalUrl: currentUrl.toString(),
        headers: hopResult.headers,
        body: hopResult.body,
        bytes: hopResult.bytes,
        latencyMs: Date.now() - startedAt,
        redirects,
      };
    }

    if (redirects >= maxRedirects) {
      throw new SafeFetchError("too_many_redirects", "Target exceeded redirect limit.");
    }

    let nextRaw: string;
    try {
      nextRaw = new URL(hopResult.headers.location, currentUrl).toString();
    } catch {
      throw new SafeFetchError("invalid_url", "Target returned a malformed redirect location.");
    }
    const nextUrl = validateHttpsTargetUrl(nextRaw);
    if (!nextUrl) {
      throw new SafeFetchError("ssrf_blocked", "Redirect target is not a permitted public HTTPS URL.");
    }

    // Never forward credentials or auth headers to a different origin.
    if (nextUrl.origin !== originalOrigin) {
      currentHeaders = stripSensitiveHeaders(currentHeaders);
    }
    currentUrl = nextUrl;
    redirects += 1;
  }
}

export { stripSensitiveHeaders as stripCrossOriginHeaders };
