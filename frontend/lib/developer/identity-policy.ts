import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  DEFAULT_INTERACTIVE_SCOPES,
  DEVELOPER_CLIENTS,
  DEVELOPER_SCOPES,
  SCOPE_DESCRIPTIONS,
  TOKEN_POLICY,
  TOKEN_PREFIX,
  VSCODE_CALLBACK_URI,
  type DeveloperClientKind,
  type DeveloperScope,
} from "./identity-constants";

export {
  DEFAULT_INTERACTIVE_SCOPES,
  DEVELOPER_CLIENTS,
  DEVELOPER_SCOPES,
  SCOPE_DESCRIPTIONS,
  TOKEN_POLICY,
  TOKEN_PREFIX,
  VSCODE_CALLBACK_URI,
  type DeveloperClientKind,
  type DeveloperScope,
};

export function isDeveloperClientKind(value: unknown): value is DeveloperClientKind {
  return value === "cli" || value === "vscode";
}

export function isValidScope(value: unknown): value is DeveloperScope {
  return typeof value === "string" && (DEVELOPER_SCOPES as readonly string[]).includes(value);
}

export function normalizeScopes(input: unknown): DeveloperScope[] | null {
  if (!Array.isArray(input) || input.length === 0 || input.length > DEVELOPER_SCOPES.length) return null;
  const set = new Set<DeveloperScope>();
  for (const item of input) {
    if (!isValidScope(item)) return null;
    set.add(item);
  }
  return Array.from(set);
}

export function parseScopeParam(raw: string | null | undefined): DeveloperScope[] {
  if (!raw || !raw.trim()) return [...DEFAULT_INTERACTIVE_SCOPES];
  const parts = raw.trim().split(/[\s,]+/).filter(Boolean);
  const validated = normalizeScopes(parts);
  return validated ?? [];
}

/** Strict allowlist for loopback CLI callbacks and the official VS Code URI callback. */
export function isAllowedRedirectUri(uri: string, clientKind: DeveloperClientKind): boolean {
  if (!uri || uri.length > 256) return false;
  if (clientKind === "vscode") {
    return uri === VSCODE_CALLBACK_URI;
  }
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:") return false;
  if (parsed.username || parsed.password || parsed.hash || parsed.search) return false;
  if (parsed.pathname !== "/callback") return false;
  if (parsed.hostname !== "127.0.0.1" && parsed.hostname !== "[::1]") return false;
  const port = Number(parsed.port);
  return Number.isInteger(port) && port >= 1024 && port <= 65535;
}

export function digestSecret(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function generateOpaqueToken(prefix: string, bytes = 32): string {
  return prefix + randomBytes(bytes).toString("base64url");
}

export function tokenPrefixForDisplay(token: string): string {
  return token.slice(0, 12);
}

export function constantTimeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function isValidCodeChallenge(challenge: string): boolean {
  return /^[A-Za-z0-9_-]{43,128}$/.test(challenge);
}

export function isValidCodeVerifier(verifier: string): boolean {
  return /^[A-Za-z0-9._~-]{43,128}$/.test(verifier);
}

export function computeS256Challenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function verifyPkceS256(verifier: string, expectedChallenge: string): boolean {
  if (!isValidCodeVerifier(verifier) || !isValidCodeChallenge(expectedChallenge)) return false;
  return constantTimeEqual(computeS256Challenge(verifier), expectedChallenge);
}

// Unambiguous Crockford-like alphabet (no 0/O/1/I/L) for RFC 8628 user codes.
const USER_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTVWXYZ";

export function generateUserCode(): string {
  const bytes = randomBytes(8);
  let out = "";
  for (let i = 0; i < 8; i++) {
    out += USER_CODE_ALPHABET[bytes[i] % USER_CODE_ALPHABET.length];
    if (i === 3) out += "-";
  }
  return out;
}

export function normalizeUserCode(raw: string): string | null {
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (cleaned.length !== 8) return null;
  for (const ch of cleaned) {
    if (!USER_CODE_ALPHABET.includes(ch)) return null;
  }
  return cleaned.slice(0, 4) + "-" + cleaned.slice(4);
}

export function sanitizeLabel(raw: unknown, fallback: string, maxLen = TOKEN_POLICY.maxLabelLength): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizePlatform(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[^\w .-]/g, "").trim().slice(0, 40);
  return cleaned || null;
}

export function hasAllScopes(granted: readonly string[], required: readonly DeveloperScope[]): boolean {
  return required.every((scope) => granted.includes(scope));
}

export function redactTokensInText(text: string): string {
  return text.replace(/\b(dma|dmr|dmc|dmd|dmp)_[A-Za-z0-9_-]{8,}\b/g, "$1_[REDACTED]");
}
