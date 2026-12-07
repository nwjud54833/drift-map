export const SESSION_COOKIE_NAMES = [
  "__Secure-authjs.session-token",
  "authjs.session-token",
] as const;

const AUTH_COOKIE_NAME_SET = new Set<string>(SESSION_COOKIE_NAMES);

const AUTH_ERROR_MESSAGES: Record<string, string> = {
  OAuthAccountNotLinked:
    "This email is already linked to another sign-in provider, or you already have an active session on another account. Sign in with your original provider, or sign out first before switching accounts.",
  AccessDenied:
    "Sign-in was denied. Check your provider account permissions or sign out first before switching accounts.",
  OAuthSignin: "Unable to start sign-in with that provider. Please try again.",
  OAuthCallbackError: "Sign-in with that provider could not be completed. Please try again.",
};

/**
 * Normalizes an email address for identity display and allowlist comparisons.
 */
export function normalizeEmail(email: string | null | undefined): string | null {
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

/**
 * Extracts Auth.js database session tokens from a raw Cookie header.
 */
export function extractSessionTokens(cookieHeader: string | null | undefined): string[] {
  if (!cookieHeader) return [];
  const tokens: string[] = [];

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) continue;
    const name = part.slice(0, eqIndex).trim();
    if (!AUTH_COOKIE_NAME_SET.has(name)) continue;

    const rawValue = part.slice(eqIndex + 1).trim();
    if (!rawValue) continue;

    let decoded = rawValue;
    try {
      decoded = decodeURIComponent(rawValue);
    } catch {
      // Keep raw cookie value when percent-decoding fails.
    }

    if (decoded && !tokens.includes(decoded)) {
      tokens.push(decoded);
    }
  }

  return tokens;
}

/**
 * Maps Auth.js query `?error=` codes to safe, actionable user-facing copy.
 */
export function getAuthErrorMessage(errorCode: string | null | undefined): string | null {
  if (typeof errorCode !== "string") return null;
  const trimmed = errorCode.trim();
  if (!trimmed) return null;
  return AUTH_ERROR_MESSAGES[trimmed] ?? "Unable to complete sign-in. Please try again.";
}
