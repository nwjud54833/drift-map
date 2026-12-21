import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import type { Provider } from "./shared";
import { Denied } from "@/lib/saas/policy";
import { isPublicIpAddress, validateHttpsTargetUrl } from "@/lib/outbound/ip";
import { defaultDnsResolver, type DnsResolver, type ResolvedAddress } from "@/lib/outbound/safe-fetch";

const bases = {
  OpenAI: "https://api.openai.com/v1",
  Anthropic: "https://api.anthropic.com/v1",
  Gemini: "https://generativelanguage.googleapis.com/v1beta",
  OpenRouter: "https://openrouter.ai/api/v1",
};
const DOMAIN_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const BLOCKED_COMPAT_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata"]);

export function validateCompatibleHost(raw: string | undefined): URL {
  const host = raw?.trim().toLowerCase() ?? "";
  if (
    !host ||
    host.length > 253 ||
    host.endsWith(".") ||
    host.includes("..") ||
    isIP(host) !== 0 ||
    BLOCKED_COMPAT_HOSTS.has(host) ||
    !DOMAIN_RE.test(host)
  ) {
    throw new Denied("Compatible host not configured or disallowed.", 503, "ai_host");
  }
  const url = validateHttpsTargetUrl("https://" + host + "/v1");
  if (!url || url.hostname !== host || (url.port !== "" && url.port !== "443")) {
    throw new Denied("Compatible host not permitted.", 503, "ai_host");
  }
  return url;
}

export async function resolvePinnedCompatibleAddress(
  host: string,
  resolver: DnsResolver = defaultDnsResolver,
): Promise<ResolvedAddress> {
  validateCompatibleHost(host);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let addresses: ResolvedAddress[];
  try {
    addresses = await Promise.race([
      resolver(host),
      new Promise<ResolvedAddress[]>((_, reject) => {
        timer = setTimeout(() => reject(new Denied("Compatible host DNS lookup timed out.", 503, "ai_host")), 3000);
      }),
    ]);
  } catch (err) {
    if (err instanceof Denied) throw err;
    throw new Denied("Unable to resolve compatible host.", 503, "ai_host");
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (!addresses.length || addresses.some((a) => !isPublicIpAddress(a.address))) {
    throw new Denied("Compatible host resolves to a non-public IP address.", 503, "ai_host");
  }
  return addresses[0];
}

function origin(provider: Provider) {
  if (provider === "Local") return "http://127.0.0.1:11434/v1";
  if (provider !== "Compatible") return bases[provider];
  // Operator-pinned public HTTPS host only. Never accept customer URLs, IPs, internal suffixes, or redirects.
  return validateCompatibleHost(process.env.DRIFTMAP_AI_COMPATIBLE_HOST).toString().replace(/\/$/, "");
}

function openPinnedCompatibleResponse(
  urlStr: string,
  method: "GET" | "POST",
  reqHeaders: Record<string, string>,
  body: string | undefined,
  address: ResolvedAddress,
  signal: AbortSignal,
): Promise<Response> {
  const url = new URL(urlStr);
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason ?? Error("stopped"));
      return;
    }
    const headers: Record<string, string> = {
      ...reqHeaders,
      host: url.host,
      "accept-encoding": "identity",
    };
    if (body !== undefined) headers["content-length"] = String(Buffer.byteLength(body, "utf8"));
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener("abort", onAbort);
      fn();
    };
    const req = httpsRequest(
      url,
      {
        method,
        headers,
        servername: url.hostname,
        lookup: ((_n: string, opts: { all?: boolean }, cb: (...args: unknown[]) => void) => {
          if (opts?.all) cb(null, [{ address: address.address, family: address.family }]);
          else cb(null, address.address, address.family);
        }) as never,
      },
      (res) => {
        const status = res.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          res.destroy();
          finish(() => reject(new Denied("Compatible host redirect blocked.", 503, "ai_redirect")));
          return;
        }
        const webStream = new ReadableStream<Uint8Array>({
          start(controller) {
            res.on("data", (chunk: Buffer) => controller.enqueue(new Uint8Array(chunk)));
            res.on("end", () => controller.close());
            res.on("error", (err) => controller.error(err));
          },
          cancel() {
            res.destroy();
          },
        });
        finish(() => resolve(new Response(webStream, { status })));
      },
    );
    const onAbort = () => {
      req.destroy();
      finish(() => reject(signal.reason ?? Error("stopped")));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => finish(() => reject(err)));
    if (body !== undefined) req.end(body);
    else req.end();
  });
}
// Bind platform keys to the operator-approved origin, even across config changes.
export function keyScope(p: Provider, id: string) {
  return "ai:" + id + ":" + origin(p);
}
function headers(p: Provider, key: string): Record<string, string> {
  if (p === "Gemini") return { "x-goog-api-key": key };
  if (p === "Anthropic") return { "x-api-key": key, "anthropic-version": "2023-06-01" };
  return { Authorization: "Bearer " + key };
}
export const running = () => process.env.DRIFTMAP_AI_ENABLED === "on";
function gate() {
  if (!running()) throw new Denied("External processing is disabled.", 503, "ai_disabled");
}
export async function listModels(p: Provider, key: string) {
  gate();
  const url = origin(p) + "/models";
  if (p === "OpenRouter") {
    const check = await fetch(origin(p) + "/key", {
      headers: headers(p, key),
      signal: AbortSignal.timeout(5000),
      redirect: "error",
      cache: "no-store",
    });
    await check.body?.cancel();
    if (!check.ok) throw new Denied("OpenRouter rejected the key.", 403, "ai_key");
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const res =
      p === "Compatible"
        ? await openPinnedCompatibleResponse(
            url,
            "GET",
            headers(p, key),
            undefined,
            await resolvePinnedCompatibleAddress(new URL(url).hostname),
            AbortSignal.timeout(5000),
          )
        : await fetch(url, {
            headers: headers(p, key),
            signal: AbortSignal.timeout(5000),
            cache: "no-store",
            redirect: "error",
          });
    if (!attempt && [502, 503, 504].includes(res.status)) {
      await res.body?.cancel();
      continue;
    }
    if (!res.ok) throw new Denied("Could not verify model access.", 403, "ai_key");
    const body = (await res.json()) as { models?: unknown; data?: unknown };
    const rows: unknown[] = Array.isArray(body?.models)
      ? body.models
      : Array.isArray(body?.data)
        ? body.data
        : [];
    return rows
      .slice(0, 2000)
      .flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as { id?: string; name?: string; supportedGenerationMethods?: string[] };
        if (row.supportedGenerationMethods && !row.supportedGenerationMethods.includes("generateContent"))
          return [];
        return [(row.id ?? row.name ?? "").replace(/^models\//, "")];
      })
      .filter(Boolean);
  }
  throw Error("unavailable");
}
export type Usage = { input?: number; output?: number; cached?: number };
export async function generate(
  p: Provider,
  model: string,
  key: string,
  text: string,
  limit: number,
  signal: AbortSignal,
  emit: (part: string) => void | Promise<void>,
) {
  gate();
  const claude = p === "Anthropic",
    gem = p === "Gemini";
  const path = gem
    ? "/models/" + encodeURIComponent(model) + ":streamGenerateContent?alt=sse"
    : claude
      ? "/messages"
      : "/chat/completions";
  const body = gem
    ? { contents: [{ parts: [{ text }] }], generationConfig: { maxOutputTokens: limit } }
    : {
        model,
        stream: true,
        messages: [{ role: "user", content: text }],
        ...(p === "OpenAI" ? { max_completion_tokens: limit } : { max_tokens: limit }),
        ...(!claude ? { stream_options: { include_usage: true } } : {}),
        ...(p === "OpenRouter" ? { provider: { allow_fallbacks: false, require_parameters: true } } : {}),
      };
  const targetUrl = origin(p) + path;
  const response =
    p === "Compatible"
      ? await openPinnedCompatibleResponse(
          targetUrl,
          "POST",
          { ...headers(p, key), "Content-Type": "application/json" },
          JSON.stringify(body),
          await resolvePinnedCompatibleAddress(new URL(targetUrl).hostname),
          signal,
        )
      : await fetch(targetUrl, {
          method: "POST",
          headers: { ...headers(p, key), "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal,
          redirect: "error",
          cache: "no-store",
        });
  if (!response.ok || !response.body) throw Error("Provider unavailable");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", onAbort, { once: true });
  const usage: Usage = {};
  let buffer = "",
    size = 0,
    finished = false,
    hasText = false;
  try {
    if (signal.aborted) throw Error("stopped");
    while (!finished) {
      const chunk = await reader.read();
      buffer += chunk.value ?? "";
      size += chunk.value?.length ?? 0;
      if (size > 1000000) throw Error("Stream too large");
      const lines = buffer.split(/\r?\n/);
      buffer = chunk.done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (raw === "[DONE]") {
          finished = true;
          break;
        }
        const v = JSON.parse(raw);
        if (v.error || v.type === "error") throw Error("Provider failure");
        const u = v.usageMetadata ?? v.usage ?? v.message?.usage;
        if (u) {
          if (gem) {
            usage.input = u.promptTokenCount;
            usage.output =
              u.totalTokenCount != null && u.promptTokenCount != null
                ? u.totalTokenCount - u.promptTokenCount
                : u.candidatesTokenCount;
            usage.cached = u.cachedContentTokenCount;
          } else if (claude) {
            if (u.input_tokens != null)
              usage.input =
                u.input_tokens + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0);
            usage.output = u.output_tokens ?? usage.output;
            usage.cached = u.cache_read_input_tokens ?? usage.cached;
          } else {
            usage.input = u.prompt_tokens;
            usage.output = u.completion_tokens;
            usage.cached = u.prompt_tokens_details?.cached_tokens;
          }
        }
        const part = gem
          ? Array.isArray(v.candidates?.[0]?.content?.parts)
            ? v.candidates[0].content.parts
                .filter(
                  (x: { thought?: boolean; text?: unknown }): x is { text: string } =>
                    Boolean(x) && !x.thought && typeof x.text === "string",
                )
                .map((x: { text: string }) => x.text)
                .join("")
            : undefined
          : claude
            ? v.delta?.text
            : v.choices?.[0]?.delta?.content;
        if (typeof part === "string" && part) {
          hasText = true;
          await emit(part);
        }
        if (v.type === "message_stop" || v.candidates?.[0]?.finishReason === "STOP") finished = true;
      }
      if (chunk.done) break;
    }
    if (!finished || !hasText) throw Error("Interrupted stream");
    return usage;
  } finally {
    signal.removeEventListener("abort", onAbort);
    await reader.cancel().catch(() => {});
  }
}
