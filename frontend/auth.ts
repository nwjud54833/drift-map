import NextAuth, { type NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import GitHub from "next-auth/providers/github";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { extractSessionTokens, normalizeEmail, SESSION_COOKIE_NAMES } from "@/lib/auth/email";

async function readCandidateSessionTokens(request?: Request | NextRequest): Promise<string[]> {
  if (request) {
    return extractSessionTokens(request.headers.get("cookie"));
  }

  try {
    const cookieStore = await cookies();
    const tokens: string[] = [];
    for (const name of SESSION_COOKIE_NAMES) {
      const value = cookieStore.get(name)?.value;
      if (value && !tokens.includes(value)) tokens.push(value);
    }
    return tokens;
  } catch {
    return [];
  }
}

async function resolveActiveSessionUserId(request?: Request | NextRequest): Promise<string | null> {
  const tokens = await readCandidateSessionTokens(request);
  const now = new Date();

  for (const sessionToken of tokens) {
    const activeSession = await prisma.session.findUnique({
      where: { sessionToken },
      select: { userId: true, expires: true },
    });
    if (activeSession && activeSession.expires > now) {
      return activeSession.userId;
    }
  }

  return null;
}

/**
 * Builds the request-scoped NextAuth configuration with database sessions,
 * canonical lowercase email handling, and explicit anti-linking guards.
 */
export function createAuthConfig(request?: Request | NextRequest): NextAuthConfig {
  const baseAdapter = PrismaAdapter(prisma);
  const adapter: typeof baseAdapter = {
    ...baseAdapter,
    createUser: baseAdapter.createUser
      ? (data) =>
          baseAdapter.createUser!({
            ...data,
            email: normalizeEmail(data.email) ?? data.email,
          })
      : undefined,
    getUserByEmail: baseAdapter.getUserByEmail
      ? async (email) => {
          const normalized = normalizeEmail(email);
          if (!normalized) return null;
          const exact =
            (await baseAdapter.getUserByEmail!(normalized)) ??
            (normalized !== email ? await baseAdapter.getUserByEmail!(email) : null);
          if (exact) return exact;
          if (typeof prisma.user.findFirst !== "function") return null;
          const matched = await prisma.user.findFirst({
            where: { email: { equals: normalized, mode: "insensitive" } },
          });
          return matched?.email ? { ...matched, email: matched.email } : null;
        }
      : undefined,
    getSessionAndUser: baseAdapter.getSessionAndUser
      ? async (sessionToken) => {
          const result = await baseAdapter.getSessionAndUser!(sessionToken);
          if (!result) return null;
          if (result.session.expires <= new Date()) {
            await Promise.resolve(baseAdapter.deleteSession?.(sessionToken)).catch(() => undefined);
            return null;
          }
          return result;
        }
      : undefined,
  };

  return {
    adapter,
    session: { strategy: "database" },
    pages: {
      signIn: "/signin",
      error: "/signin",
    },
    // Vercel supplies a trusted host header; local development opts in through AUTH_TRUST_HOST.
    trustHost: process.env.AUTH_TRUST_HOST === "true" || process.env.VERCEL === "1",
    callbacks: {
      async signIn({ account }) {
        if (!account) return true;

        const activeUserId = await resolveActiveSessionUserId(request);
        if (!activeUserId) return true;

        const existingAccount = await prisma.account.findUnique({
          where: {
            provider_providerAccountId: {
              provider: account.provider,
              providerAccountId: account.providerAccountId,
            },
          },
          select: { userId: true },
        });

        // Option A: reject silent cross-account linking while a session is already active.
        if (!existingAccount || existingAccount.userId !== activeUserId) {
          return "/signin?error=OAuthAccountNotLinked";
        }

        return true;
      },
      session({ session, user }) {
        // The database adapter also supplies sessionToken and private User fields.
        // Only serialize the identity fields needed by the UI and API guards.
        return {
          expires: session.expires,
          user: {
            id: user.id,
            name: user.name,
            email: normalizeEmail(user.email),
            image: user.image,
          },
        };
      },
    },
    providers: [
      Google({
        clientId: process.env.AUTH_GOOGLE_ID,
        clientSecret: process.env.AUTH_GOOGLE_SECRET,
        authorization: { params: { scope: "openid email profile" } },
      }),
      GitHub({
        clientId: process.env.AUTH_GITHUB_ID,
        clientSecret: process.env.AUTH_GITHUB_SECRET,
      }),
    ],
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth((request) => createAuthConfig(request));
