import type { Metadata } from "next";
import packageJson from "@/package.json";

export const DEFAULT_ADMIN_PAGE_SIZE = 25;
export const MAX_ADMIN_PAGE_SIZE = 50;
export const MAX_SEARCH_QUERY_LENGTH = 200;

export const ADMIN_PAGE_ROBOTS: NonNullable<Metadata["robots"]> = {
  index: false,
  follow: false,
};

export const REQUIRED_HEALTH_ENV_NAMES = [
  "DATABASE_URL",
  "AUTH_SECRET",
  "AUTH_GOOGLE_ID",
  "AUTH_GOOGLE_SECRET",
  "AUTH_GITHUB_ID",
  "AUTH_GITHUB_SECRET",
  "DRIFTMAP_ADMIN_EMAILS",
  "NEXT_PUBLIC_APP_URL",
] as const;

export const OPTIONAL_HEALTH_ENV_NAMES = [
  "DRIFTMAP_TOKEN_PEPPER",
  "CRON_SECRET",
  "STRIPE_WEBHOOK_SECRET",
  "UPSTASH_REDIS_REST_URL",
  "DRIFTMAP_S3_BUCKET",
] as const;

/**
 * Masks an email address by showing the first character + `***@domain` when
 * the local part has 2+ characters, or `***@domain` for 1-character local parts.
 * Returns `""` for empty strings and `"***"` when no `@` sign is present.
 */
export function maskEmail(email: string | null | undefined): string {
  const trimmed = (email ?? "").trim();
  if (!trimmed) return "";

  const atIndex = trimmed.indexOf("@");
  if (atIndex === -1) return "***";

  const localPart = trimmed.slice(0, atIndex);
  const domainPart = trimmed.slice(atIndex + 1);
  if (!domainPart) return "***";

  const chars = [...localPart];
  if (chars.length <= 1) return `***@${domainPart}`;
  return `${chars[0]}***@${domainPart}`;
}

/** Clamps admin pagination to 25 rows by default and a hard cap of 50 rows. */
export function parseAdminPagination(
  pageParam?: string | string[] | null,
  pageSizeParam?: string | string[] | null,
): { page: number; pageSize: number; take: number; skip: number } {
  const rawPage = Array.isArray(pageParam) ? pageParam[0] : pageParam;
  const rawSize = Array.isArray(pageSizeParam) ? pageSizeParam[0] : pageSizeParam;

  const parsedPage = Number.parseInt(rawPage ?? "1", 10);
  const parsedSize = Number.parseInt(rawSize ?? String(DEFAULT_ADMIN_PAGE_SIZE), 10);

  const page = Number.isFinite(parsedPage) && parsedPage >= 1 ? Math.min(parsedPage, 10_000) : 1;
  const take = Number.isFinite(parsedSize) && parsedSize >= 1
    ? Math.min(parsedSize, MAX_ADMIN_PAGE_SIZE)
    : DEFAULT_ADMIN_PAGE_SIZE;

  return {
    page,
    pageSize: take,
    take,
    skip: (page - 1) * take,
  };
}

export function parseAdminSearchQuery(queryParam?: string | string[] | null): string {
  const raw = Array.isArray(queryParam) ? queryParam[0] : queryParam;
  return (raw ?? "").trim().slice(0, MAX_SEARCH_QUERY_LENGTH);
}

/** Returns midnight UTC `Date` shifted by `offsetDays` from the UTC date of `now`. */
export function utcDayStart(now = new Date(), offsetDays = 0): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offsetDays));
}

export function formatUtcDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatUtcTimestamp(date: Date | null | undefined): string {
  if (!date) return "unknown";
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export interface DailyMetricRow {
  day: string;
  snapshots: number;
  diffs: number;
  onboardingProfiles: number;
}

export interface RawDayCount {
  day: string;
  count: number | bigint;
}

/** Builds a contiguous 30-day UTC series sorted newest-first or oldest-first. */
export function buildDailyTrendSeries(
  days: number,
  now: Date,
  snapshotRows: readonly RawDayCount[],
  diffRows: readonly RawDayCount[],
  profileRows: readonly RawDayCount[],
): DailyMetricRow[] {
  const mapCounts = (rows: readonly RawDayCount[]) => {
    const map = new Map<string, number>();
    for (const row of rows) map.set(row.day, Number(row.count) || 0);
    return map;
  };
  const snapshotsMap = mapCounts(snapshotRows);
  const diffsMap = mapCounts(diffRows);
  const profilesMap = mapCounts(profileRows);

  const result: DailyMetricRow[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const dayKey = formatUtcDateKey(utcDayStart(now, -offset));
    result.push({
      day: dayKey,
      snapshots: snapshotsMap.get(dayKey) ?? 0,
      diffs: diffsMap.get(dayKey) ?? 0,
      onboardingProfiles: profilesMap.get(dayKey) ?? 0,
    });
  }
  return result;
}

export interface EnvPresenceRow {
  name: string;
  status: "SET" | "NOT SET";
}

/** Checks boolean presence of allowlisted env variable names; never returns values. */
export function inspectEnvPresence(names: readonly string[]): EnvPresenceRow[] {
  return names.map((name) => {
    const raw = process.env[name];
    return {
      name,
      status: typeof raw === "string" && raw.trim().length > 0 ? "SET" : "NOT SET",
    };
  });
}

export function getAdminHealthRuntimeMeta(): {
  commit: string;
  appVersion: string;
  environment: string;
} {
  const sha = process.env.VERCEL_GIT_COMMIT_SHA?.trim();
  const commit = sha ? sha.slice(0, 7) : "unknown";
  const env = process.env.VERCEL_ENV?.trim() || "unset";
  return {
    commit,
    appVersion: packageJson.version,
    environment: env,
  };
}
