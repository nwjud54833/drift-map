const REDACT_KEYS = /(token|secret|authorization|password|cookie|database_url|signingsecret|tokenhash|apikey|api_key)/i;

function sanitizeValue(value: unknown, depth = 0): unknown {
  if (depth > 4) return "[truncated]";
  if (value === null || value === undefined) return value;
  if (value instanceof Error) {
    const errorCode = (value as unknown as { code?: unknown }).code;
    return {
      name: value.name,
      message: value.message.slice(0, 500),
      ...(typeof errorCode === "string" ? { code: errorCode } : {}),
    };
  }
  if (Array.isArray(value)) return value.slice(0, 20).map((entry) => sanitizeValue(entry, depth + 1));
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = REDACT_KEYS.test(key) ? "[redacted]" : sanitizeValue(entry, depth + 1);
    }
    return out;
  }
  if (typeof value === "string" && value.length > 500) return `${value.slice(0, 500)}…`;
  return value;
}

function emit(level: "info" | "warn" | "error", event: string, context?: Record<string, unknown>) {
  if (process.env.NODE_ENV === "test" && process.env.DRIFTMAP_LOG_IN_TESTS !== "1") return;
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...(context ? (sanitizeValue(context) as Record<string, unknown>) : {}),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.info(line);
}

export const logger = {
  info: (event: string, context?: Record<string, unknown>) => emit("info", event, context),
  warn: (event: string, context?: Record<string, unknown>) => emit("warn", event, context),
  error: (event: string, context?: Record<string, unknown>) => emit("error", event, context),
};
