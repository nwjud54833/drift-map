import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const ENVELOPE_VERSION = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;

export class SecretKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretKeyError";
  }
}

export interface SecretKeyring {
  activeKeyId: string;
  activeKey: Buffer;
  keys: Map<string, Buffer>;
}

function decodeKeyMaterial(raw: string): Buffer {
  const trimmed = raw.trim();
  if (/^[0-9a-f]{64}$/i.test(trimmed)) return Buffer.from(trimmed, "hex");
  const asBase64 = Buffer.from(trimmed, "base64");
  if (asBase64.length === KEY_BYTES) return asBase64;
  // Base64url fallback
  const asB64Url = Buffer.from(trimmed, "base64url");
  if (asB64Url.length === KEY_BYTES) return asB64Url;
  throw new SecretKeyError("Encryption key must be 32 bytes (64 hex chars or base64).");
}

function deriveKeyId(key: Buffer, explicitId?: string): string {
  if (explicitId && /^[a-zA-Z0-9_-]{1,24}$/.test(explicitId)) return explicitId;
  return createHash("sha256").update(key).digest("hex").slice(0, 8);
}

/**
 * Loads the versioned AES-256-GCM keyring from environment variables:
 * - DRIFTMAP_SECRETS_KEY: active 32-byte key (hex or base64)
 * - DRIFTMAP_SECRETS_KEY_ID: optional active key identifier (defaults to SHA-256 prefix)
 * - DRIFTMAP_SECRETS_KEYS_PREVIOUS: optional JSON map {"oldId":"<hex|base64>", ...}
 */
export function loadSecretKeyring(env: NodeJS.ProcessEnv = process.env): SecretKeyring {
  const rawActive = env.DRIFTMAP_SECRETS_KEY;
  if (!rawActive?.trim()) {
    throw new SecretKeyError("DRIFTMAP_SECRETS_KEY is not configured.");
  }
  const activeKey = decodeKeyMaterial(rawActive);
  const activeKeyId = deriveKeyId(activeKey, env.DRIFTMAP_SECRETS_KEY_ID?.trim());
  const keys = new Map<string, Buffer>([[activeKeyId, activeKey]]);

  if (env.DRIFTMAP_SECRETS_KEYS_PREVIOUS?.trim()) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(env.DRIFTMAP_SECRETS_KEYS_PREVIOUS);
    } catch {
      throw new SecretKeyError("DRIFTMAP_SECRETS_KEYS_PREVIOUS must be valid JSON.");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new SecretKeyError("DRIFTMAP_SECRETS_KEYS_PREVIOUS must be an object map.");
    }
    for (const [id, material] of Object.entries(parsed)) {
      if (typeof material !== "string" || !/^[a-zA-Z0-9_-]{1,24}$/.test(id)) {
        throw new SecretKeyError("Invalid entry in DRIFTMAP_SECRETS_KEYS_PREVIOUS.");
      }
      keys.set(id, decodeKeyMaterial(material));
    }
  }
  return { activeKeyId, activeKey, keys };
}

/**
 * Encrypts a UTF-8 secret into a versioned authenticated envelope:
 *   v1:<keyId>:<iv_b64url>:<tag_b64url>:<ciphertext_b64url>
 * Optional AAD binds the ciphertext to its logical owner/purpose (prevents swapping).
 */
export function encryptSecret(plaintext: string, aad = "", keyring = loadSecretKeyring()): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyring.activeKey, iv);
  if (aad) cipher.setAAD(Buffer.from(aad, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    ENVELOPE_VERSION,
    keyring.activeKeyId,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(":");
}

export function decryptSecret(envelope: string, aad = "", keyring = loadSecretKeyring()): string {
  const parts = envelope.split(":");
  if (parts.length !== 5 || parts[0] !== ENVELOPE_VERSION) {
    throw new SecretKeyError("Unsupported or malformed encrypted secret envelope.");
  }
  const [, keyId, ivB64, tagB64, dataB64] = parts;
  const key = keyring.keys.get(keyId);
  if (!key) {
    throw new SecretKeyError(`Unknown encryption key identifier: ${keyId}`);
  }
  const iv = Buffer.from(ivB64, "base64url");
  const tag = Buffer.from(tagB64, "base64url");
  const data = Buffer.from(dataB64, "base64url");
  if (iv.length !== IV_BYTES || tag.length !== 16) {
    throw new SecretKeyError("Invalid encrypted secret parameters.");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  if (aad) decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
}

/** Returns true when an envelope was encrypted with a previous key and should be re-encrypted. */
export function needsReencryption(envelope: string, keyring = loadSecretKeyring()): boolean {
  const parts = envelope.split(":");
  return parts.length !== 5 || parts[0] !== ENVELOPE_VERSION || parts[1] !== keyring.activeKeyId;
}

export function generateWebhookSigningSecret(): string {
  return `dmwh_${randomBytes(24).toString("base64url")}`;
}

export function signWebhookPayload(body: string, secret: string, timestampSeconds: number): string {
  const signed = `${timestampSeconds}.${body}`;
  const digest = createHmac("sha256", secret).update(signed, "utf8").digest("hex");
  return `t=${timestampSeconds},v1=${digest}`;
}

export function verifyBearerSecret(authorizationHeader: string | null, expectedSecret: string | undefined): boolean {
  if (!authorizationHeader || !expectedSecret || Buffer.byteLength(expectedSecret, "utf8") < 32) {
    return false;
  }
  const match = /^Bearer ([\x21-\x7e]{1,512})$/.exec(authorizationHeader.trim());
  if (!match) return false;
  const supplied = Buffer.from(match[1], "utf8");
  const expected = Buffer.from(expectedSecret, "utf8");
  if (supplied.length !== expected.length) return false;
  return timingSafeEqual(supplied, expected);
}
