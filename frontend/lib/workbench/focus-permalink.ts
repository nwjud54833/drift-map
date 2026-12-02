import type { Finding } from "@/lib/driftmap/presentation";

export const FOCUS_PATH_PARAM = "focusPath";
const MAX_FOCUS_PATH_LENGTH = 2048;

/** Extracts and validates the `focusPath` query parameter from a URL search string. */
export function parseFocusPathParam(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_FOCUS_PATH_LENGTH) return null;
  return trimmed;
}

/**
 * Builds a shareable Workbench URL with `focusPath` encoded while preserving
 * existing URL state such as `?review=` or `?view=`.
 */
export function buildFocusPermalink(currentUrl: string, focusPath: string): string {
  const url = new URL(currentUrl, "https://driftmap.in");
  url.searchParams.set(FOCUS_PATH_PARAM, focusPath);
  return url.toString();
}

function normalizePointer(pointer: string): string {
  const trimmed = pointer.trim();
  if (!trimmed) return "";
  const withLeadingSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeadingSlash.length > 1 ? withLeadingSlash.replace(/\/+$/, "") : withLeadingSlash;
}

/**
 * Finds the best matching diff node index for a deep-linked `focusPath`.
 * Prefers exact pointer/id equality, then normalized slash equality, then
 * case-insensitive fallback.
 */
export function findFindingIndexByFocusPath(
  findings: readonly Pick<Finding, "pointer" | "id">[],
  focusPath: string | null | undefined,
): number {
  const parsed = parseFocusPathParam(focusPath);
  if (!parsed || findings.length === 0) return -1;

  const exact = findings.findIndex((item) => item.pointer === parsed || item.id === parsed);
  if (exact >= 0) return exact;

  const normalizedTarget = normalizePointer(parsed);
  const normalizedMatch = findings.findIndex((item) => normalizePointer(item.pointer) === normalizedTarget);
  if (normalizedMatch >= 0) return normalizedMatch;

  const lowerTarget = normalizedTarget.toLowerCase();
  return findings.findIndex((item) => normalizePointer(item.pointer).toLowerCase() === lowerTarget);
}
