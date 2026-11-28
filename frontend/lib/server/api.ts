import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { MAX_API_BODY_BYTES, readJsonBody } from "./http";

export { MAX_API_BODY_BYTES, readJsonBody };
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

export async function authenticatedUserId(): Promise<string | null> {
  const session = await auth();
  return session?.user?.id ?? null;
}

export async function requireAuthenticatedUser(): Promise<{ ok: true; userId: string } | { ok: false; response: NextResponse }> {
  try {
    const userId = await authenticatedUserId();
    return userId
      ? { ok: true, userId }
      : { ok: false, response: apiError("Sign in is required.", 401) };
  } catch {
    return { ok: false, response: apiError("Unable to verify your session.", 500) };
  }
}

export function apiError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}
