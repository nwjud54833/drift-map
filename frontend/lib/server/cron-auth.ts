import { timingSafeEqual } from "node:crypto";
import { ServiceUnavailableError, UnauthorizedError } from "./errors";

export function requireCronAuthorization(request: Request): void {
  const configured = process.env.CRON_SECRET?.trim();
  if (!configured) {
    throw new ServiceUnavailableError("CRON_SECRET is not configured for background job execution.");
  }
  const authorization = request.headers.get("authorization") ?? "";
  const match = /^Bearer (.+)$/.exec(authorization);
  if (!match) throw new UnauthorizedError("Valid job authorization is required.");

  const expected = Buffer.from(configured, "utf8");
  const supplied = Buffer.from(match[1].trim(), "utf8");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    throw new UnauthorizedError("Valid job authorization is required.");
  }
}
