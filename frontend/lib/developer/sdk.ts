import { DriftError } from "./engine";
import type { ContractDirection, StoredContract } from "@/lib/contract/types";

export * from "./engine";
export {setupConnector} from "../connectors/setup";
import { connectors, compareSchemas, compareApi, apiSnapshot } from "../connectors/catalog";
import { compareMongo, mongoSnapshot } from "../connectors/mongo";

export function listConnectors(): {id:string;name:string;group:string;capabilities:readonly string[]}[]{return connectors()}
export function schemaReport(before:string,after:string,options:{failOn?:"breaking"|"warning";mappings?:{relation:string;column:string;apiPointer:string}[]}={}):{
  passed:boolean; summary:Record<string,number>;findings:{path:string;severity:string;rule:string;recommendation:string;impacts:string[]}[]
}{return compareSchemas(before,after,options.mappings,options.failOn)}
export function apiContract(provider:string,text:string):object{return apiSnapshot(provider,text)}
export function apiReport(provider:string,before:string,after:string):object{return compareApi(provider,before,after)}
export function documentSchema(text:string,mode:"validator"|"schema"|"samples"):object{return mongoSnapshot(text,mode)}
export function documentReport(before:string,after:string,mode:"validator"|"schema"|"samples"):object{return compareMongo(before,after,mode)}

const DEFAULT_BASE_URL = "https://driftmap.in";
const MAX_DOCUMENT_BYTES = 2 * 1024 * 1024;
const UUID_PATTERN = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const TOKEN_PATTERN = /^[a-z0-9_.-]{1,4096}$/i;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{7,64}$/i;
const ACTOR_PATTERN = /^[A-Za-z0-9_.\-[\]]{1,100}$/;
const IDEMPOTENCY_KEY_PATTERN = /^[\x21-\x7e]{1,256}$/;

export type Baseline = {
  workspaceId: string;
  workspaceName: string;
  direction: ContractDirection;
  snapshotId: string;
  versionLabel: string;
  contract: StoredContract;
  samples: unknown[];
};

export type Promotion = {
  status: "promoted";
  snapshot: {
    id: string;
    versionLabel: string;
    createdAt: string;
  };
};

export interface WorkspaceOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
}

export interface PromoteOptions {
  versionLabel?: string;
  commitSha?: string;
  actor?: string;
  idempotencyKey?: string;
}

function normalizeBaseUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new DriftError("options", "Invalid DriftMap base URL.");
  }
  const hostname = parsed.hostname.toLowerCase();
  const isLoopback = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopback)) {
    throw new DriftError("options", "DriftMap base URL must use HTTPS (HTTP is permitted only for loopback testing).");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new DriftError("options", "DriftMap base URL must not include credentials, query parameters, or fragments.");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function parseNonNegativeInt(value: string | null): number | undefined {
  if (!value) return undefined;
  const parsed = Number(value.trim());
  if (!Number.isFinite(parsed) || parsed < 0) return undefined;
  return Math.floor(parsed);
}

function parseRateLimit(headers: Headers) {
  const limit = parseNonNegativeInt(headers.get("ratelimit-limit"));
  const remaining = parseNonNegativeInt(headers.get("ratelimit-remaining"));
  const reset = parseNonNegativeInt(headers.get("ratelimit-reset"));
  if (limit === undefined && remaining === undefined && reset === undefined) return undefined;
  return {
    ...(limit !== undefined ? { limit } : {}),
    ...(remaining !== undefined ? { remaining } : {}),
    ...(reset !== undefined ? { reset } : {}),
  };
}

function utf8ByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export class Workspace {
  readonly #url: string;
  readonly #timeoutMs: number;
  readonly #fetchImpl: typeof globalThis.fetch;

  constructor(id: string, optionsOrTimeout: number | WorkspaceOptions = 15000) {
    if (!UUID_PATTERN.test(id)) {
      throw new DriftError("options", "Invalid workspace UUID.");
    }
    const opts: WorkspaceOptions =
      typeof optionsOrTimeout === "number" ? { timeoutMs: optionsOrTimeout } : optionsOrTimeout ?? {};
    const timeoutMs = opts.timeoutMs ?? 15000;
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw new DriftError("options", "Timeout must be an integer between 1 and 120000 milliseconds.");
    }
    const baseUrl = normalizeBaseUrl(opts.baseUrl ?? DEFAULT_BASE_URL);
    this.#url = `${baseUrl}/api/v1/workspaces/${id}/baseline`;
    this.#timeoutMs = timeoutMs;
    this.#fetchImpl = opts.fetch ?? globalThis.fetch;
  }

  async #call(token: string, options?: { body: string; idempotencyKey?: string }): Promise<Record<string, unknown>> {
    if (!TOKEN_PATTERN.test(token || "")) {
      throw new DriftError("auth", "Supply a valid workspace-scoped bearer token.");
    }
    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    };
    if (options) {
      headers["Content-Type"] = "application/json";
      if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
    }

    let response: Response;
    try {
      response = await this.#fetchImpl(this.#url, {
        method: options ? "POST" : "GET",
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: AbortSignal.timeout(this.#timeoutMs),
        headers,
        ...(options ? { body: options.body } : {}),
      });
    } catch (error) {
      if (error instanceof DriftError) throw error;
      throw new DriftError("network", "Unable to complete DriftMap request.");
    }

    if (!response.ok) {
      const retryAfter = parseNonNegativeInt(response.headers.get("retry-after"));
      const rateLimit = parseRateLimit(response.headers);
      let message = `DriftMap returned HTTP ${response.status}.`;
      let serverCode: string | undefined;
      try {
        const errorBody = (await response.json()) as { error?: unknown; code?: unknown };
        if (typeof errorBody?.error === "string" && errorBody.error.trim()) {
          message = errorBody.error.trim();
        }
        if (typeof errorBody?.code === "string" && errorBody.code.trim()) {
          serverCode = errorBody.code.trim();
        }
      } catch {
        /* Non-JSON error body; keep status summary only. */
      }
      throw new DriftError("http", message, response.status, { serverCode, retryAfter, rateLimit });
    }

    let data: unknown;
    try {
      data = await response.json();
    } catch {
      throw new DriftError("response", "DriftMap returned invalid JSON.");
    }
    if (!data || typeof data !== "object") {
      throw new DriftError("response", "Invalid DriftMap response.");
    }
    const record = data as Record<string, unknown>;
    if (options) {
      const snapshot = record.snapshot as Record<string, unknown> | undefined;
      if (record.status !== "promoted" || typeof snapshot?.id !== "string") {
        throw new DriftError("response", "Invalid DriftMap promotion response.");
      }
    } else {
      const baseline = record.baseline as Record<string, unknown> | undefined;
      if (!baseline || typeof baseline.contract !== "object" || baseline.contract === null) {
        throw new DriftError("response", "Invalid DriftMap baseline response.");
      }
    }
    return record;
  }

  async read(token: string): Promise<Baseline> {
    const data = await this.#call(token);
    return data.baseline as Baseline;
  }

  async promote(
    token: string,
    document: string,
    optionsOrVersionLabel?: string | PromoteOptions,
  ): Promise<Promotion> {
    if (typeof document !== "string" || document.length === 0) {
      throw new DriftError("input", "Promotion document must be a non-empty JSON or OpenAPI 3.0 string.");
    }
    if (utf8ByteLength(document) > MAX_DOCUMENT_BYTES) {
      throw new DriftError("input", "Promotion document exceeds the 2 MiB limit.");
    }
    const opts: PromoteOptions =
      typeof optionsOrVersionLabel === "string"
        ? { versionLabel: optionsOrVersionLabel }
        : optionsOrVersionLabel ?? {};

    const payload: Record<string, string> = { document };
    if (opts.versionLabel !== undefined) {
      const trimmed = opts.versionLabel.trim();
      if (!trimmed || trimmed.length > 100) {
        throw new DriftError("options", "versionLabel must be between 1 and 100 characters.");
      }
      payload.versionLabel = trimmed;
    }
    if (opts.commitSha !== undefined) {
      const trimmed = opts.commitSha.trim();
      if (!COMMIT_SHA_PATTERN.test(trimmed)) {
        throw new DriftError("options", "commitSha must be 7–64 hexadecimal characters.");
      }
      payload.commitSha = trimmed;
    }
    if (opts.actor !== undefined) {
      const trimmed = opts.actor.trim();
      if (!ACTOR_PATTERN.test(trimmed)) {
        throw new DriftError("options", "actor contains unsupported characters.");
      }
      payload.actor = trimmed;
    }
    if (opts.idempotencyKey !== undefined && !IDEMPOTENCY_KEY_PATTERN.test(opts.idempotencyKey)) {
      throw new DriftError("options", "idempotencyKey must be 1–256 printable non-space ASCII characters.");
    }

    const data = await this.#call(token, {
      body: JSON.stringify(payload),
      idempotencyKey: opts.idempotencyKey,
    });
    return data as Promotion;
  }
}
