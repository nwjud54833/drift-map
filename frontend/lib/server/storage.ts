import { createHash, createHmac } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { getS3Config } from "./config";

export interface SnapshotStorageMetadata {
  contentSha256: string;
  byteSize: number;
  storageProvider: "postgres" | "s3";
  storageKey: string | null;
}

export function sha256Hex(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac("sha256", key).update(data).digest();
}

function signS3Request(options: {
  method: "PUT" | "GET" | "DELETE";
  endpoint: string;
  bucket: string;
  key: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  body?: Buffer;
  contentType?: string;
}) {
  const url = new URL(`${options.endpoint}/${options.bucket}/${options.key}`);
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(options.body ?? Buffer.alloc(0));

  const headers: Record<string, string> = {
    host: url.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": amzDate,
    ...(options.contentType ? { "content-type": options.contentType } : {}),
  };

  const sortedHeaderKeys = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headers[k]}\n`).join("");
  const signedHeaders = sortedHeaderKeys.join(";");
  const canonicalRequest = [
    options.method,
    url.pathname,
    "",
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${options.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, credentialScope, sha256Hex(canonicalRequest)].join("\n");
  const kDate = hmac(`AWS4${options.secretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, options.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  headers.authorization = `AWS4-HMAC-SHA256 Credential=${options.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { url: url.toString(), headers };
}

function stableContractContentHash(contract: unknown, samples: unknown[]): string {
  if (contract && typeof contract === "object") {
    const record = contract as Record<string, unknown>;
    if (record.kind === "openapi") {
      return sha256Hex(JSON.stringify({ kind: "openapi", version: record.version, document: record.document }));
    }
    const sampleValues = samples.map((sample) =>
      sample && typeof sample === "object" && "value" in sample
        ? (sample as { value: unknown }).value
        : sample,
    );
    return sha256Hex(JSON.stringify({
      fingerprint: record.fingerprint,
      rootKinds: record.rootKinds,
      nodes: record.nodes,
      samples: sampleValues,
    }));
  }
  return sha256Hex(JSON.stringify({ contract, samples }));
}

export async function prepareSnapshotStorage(options: {
  workspaceId: string;
  contract: unknown;
  samples: unknown[];
}): Promise<SnapshotStorageMetadata> {
  const serialized = JSON.stringify({ contract: options.contract, samples: options.samples });
  const byteSize = Buffer.byteLength(serialized, "utf8");
  const contentSha256 = stableContractContentHash(options.contract, options.samples);
  const s3 = getS3Config();

  // Only offload large snapshots (> 64 KiB) when S3/R2 is explicitly configured.
  if (!s3 || byteSize < 64 * 1024) {
    return { contentSha256, byteSize, storageProvider: "postgres", storageKey: null };
  }

  const storageKey = `snapshots/${options.workspaceId}/${contentSha256}.json.gz`;
  const gzipped = gzipSync(Buffer.from(serialized, "utf8"), { level: 6 });
  const signed = signS3Request({
    method: "PUT",
    ...s3,
    key: storageKey,
    body: gzipped,
    contentType: "application/gzip",
  });

  try {
    const response = await fetch(signed.url, {
      method: "PUT",
      headers: { ...signed.headers, "content-encoding": "gzip" },
      body: new Uint8Array(gzipped),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return { contentSha256, byteSize, storageProvider: "postgres", storageKey: null };
    }
    return { contentSha256, byteSize, storageProvider: "s3", storageKey };
  } catch {
    return { contentSha256, byteSize, storageProvider: "postgres", storageKey: null };
  }
}

export async function readOffloadedSnapshotBlob(storageKey: string): Promise<{ contract?: unknown; samples?: unknown[] } | null> {
  const s3 = getS3Config();
  if (!s3 || !storageKey) return null;
  const signed = signS3Request({ method: "GET", ...s3, key: storageKey });
  try {
    const response = await fetch(signed.url, { headers: signed.headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) return null;
    const raw = Buffer.from(await response.arrayBuffer());
    const decompressed = raw[0] === 0x1f && raw[1] === 0x8b ? gunzipSync(raw) : raw;
    return JSON.parse(decompressed.toString("utf8")) as { contract?: unknown; samples?: unknown[] };
  } catch {
    return null;
  }
}

export async function deleteOffloadedSnapshotBlob(storageKey: string | null | undefined): Promise<void> {
  const s3 = getS3Config();
  if (!s3 || !storageKey) return;
  const signed = signS3Request({ method: "DELETE", ...s3, key: storageKey });
  try {
    await fetch(signed.url, { method: "DELETE", headers: signed.headers, signal: AbortSignal.timeout(5_000) });
  } catch {
    /* Best-effort blob cleanup; orphan sweeps can prune unreferenced keys. */
  }
}
