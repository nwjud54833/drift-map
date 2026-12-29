import { createElement, type ReactNode } from "react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const headerStore = vi.hoisted(() => {
  process.env.AUTH_SECRET ??= "test-secret-for-auth-identity-repro-only";
  process.env.AUTH_TRUST_HOST ??= "true";
  process.env.AUTH_GITHUB_ID ??= "gh-client-id";
  process.env.AUTH_GITHUB_SECRET ??= "gh-client-secret";
  process.env.AUTH_GOOGLE_ID ??= "google-client-id";
  process.env.AUTH_GOOGLE_SECRET ??= "google-client-secret";
  return {
    headers: new Headers(),
    cookies: new Map<string, string>(),
  };
});

const prismaMock = vi.hoisted(() => ({
  adminRole: {findUnique: async()=>({user:{subscription:{status:"active",suspended:false}}})},
  user: {
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  account: {
    findUnique: vi.fn(),
    create: vi.fn(),
  },
  session: {
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

const notFoundMock = vi.hoisted(() =>
  vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
);

const useSessionMock = vi.hoisted(() =>
  vi.fn(() => ({ status: "unauthenticated", data: null as unknown })),
);

const signOutMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/db/prisma", () => ({ prisma: prismaMock }));
vi.mock("next-auth", async () => {
  const { Auth } = await import("@auth/core");
  return {
    default: (configOrFn: unknown) => {
      const resolveConfig = async (req?: Request) => {
        const cfg = typeof configOrFn === "function"
          ? await (configOrFn as (request?: Request) => Record<string, unknown>)(req)
          : (configOrFn as Record<string, unknown>);
        return {
          ...cfg,
          basePath: "/api/auth",
          secret: process.env.AUTH_SECRET,
          trustHost: true,
        };
      };
      const httpHandler = async (req: Request) => Auth(req, await resolveConfig(req) as never);
      const auth = async () => {
        const res = await Auth(
          new Request("http://localhost:3000/api/auth/session", { headers: headerStore.headers }),
          await resolveConfig(undefined) as never,
        );
        if (!(res instanceof Response) || !res.ok) return null;
        return res.json();
      };
      return {
        handlers: { GET: httpHandler, POST: httpHandler },
        auth,
        signIn: vi.fn(),
        signOut: vi.fn(),
      };
    },
  };
});
vi.mock("next/headers", () => ({
  headers: async () => headerStore.headers,
  cookies: async () => ({
    get: (name: string) => {
      const value = headerStore.cookies.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll: () => Array.from(headerStore.cookies, ([name, value]) => ({ name, value })),
  }),
}));
vi.mock("next/navigation", () => ({ notFound: notFoundMock }));
vi.mock("next-auth/react", () => ({
  useSession: useSessionMock,
  signOut: signOutMock,
}));

import { handlers } from "@/auth";
import { requireAdmin } from "@/lib/admin/access";
import { requireVerifiedAdmin } from "@/lib/server/admin-auth";
import SignInPage from "@/app/signin/page";
import { AuthPage } from "@/components/auth/auth-page";

function extractCookiePairs(setCookies: string[]): Map<string, string> {
  const jar = new Map<string, string>();
  for (const raw of setCookies) {
    const [pair] = raw.split(";");
    const eqIndex = pair.indexOf("=");
    if (eqIndex > 0) {
      jar.set(pair.slice(0, eqIndex).trim(), pair.slice(eqIndex + 1).trim());
    }
  }
  return jar;
}

function serializeCookieJar(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function futureExpiry(): Date {
  return new Date(Date.now() + 24 * 60 * 60 * 1000);
}

async function runGithubOAuthCallback(options: {
  existingSessionCookie?: string;
}): Promise<Response> {
  const csrfRes = await handlers.GET(new NextRequest("http://localhost:3000/api/auth/csrf"));
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  const jar = extractCookiePairs(csrfRes.headers.getSetCookie());
  if (options.existingSessionCookie) {
    const [name, value] = options.existingSessionCookie.split("=");
    jar.set(name, value);
  }

  const signInRes = await handlers.POST(
    new NextRequest("http://localhost:3000/api/auth/signin/github", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        cookie: serializeCookieJar(jar),
      },
      body: new URLSearchParams({
        csrfToken,
        callbackUrl: "/workbench",
      }),
    }),
  );

  for (const [k, v] of extractCookiePairs(signInRes.headers.getSetCookie())) {
    jar.set(k, v);
  }

  const authUrl = new URL(signInRes.headers.get("location")!);
  const state = authUrl.searchParams.get("state") ?? "";

  return handlers.GET(
    new NextRequest(
      `http://localhost:3000/api/auth/callback/github?code=gh-code-1&state=${encodeURIComponent(state)}`,
      {
        headers: {
          cookie: serializeCookieJar(jar),
        },
      },
    ),
  );
}

describe("auth identity & account-linking protections", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    headerStore.headers = new Headers();
    headerStore.cookies.clear();
    useSessionMock.mockReturnValue({ status: "unauthenticated", data: null });

    vi.stubEnv("AUTH_SECRET", "test-secret-for-auth-identity-repro-only");
    vi.stubEnv("AUTH_TRUST_HOST", "true");
    vi.stubEnv("AUTH_GITHUB_ID", "gh-client-id");
    vi.stubEnv("AUTH_GITHUB_SECRET", "gh-client-secret");
    vi.stubEnv("AUTH_GOOGLE_ID", "google-client-id");
    vi.stubEnv("AUTH_GOOGLE_SECRET", "google-client-secret");
    vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "admin@driftmap.in");

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.startsWith("https://github.com/login/oauth/access_token")) {
        return new Response(JSON.stringify({ access_token: "gh-access-tok", token_type: "bearer" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url === "https://api.github.com/user") {
        return new Response(
          JSON.stringify({
            id: 424242,
            login: "gh-owner",
            name: "GitHub Owner",
            email: "owner@outlook.com",
            avatar_url: "https://avatars.githubusercontent.com/u/424242",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it("rejects silent cross-account OAuth linking when a session is already active", async () => {
    const googleUser = {
      id: "user-google",
      name: "Google Owner",
      email: "owner@gmail.com",
      emailVerified: null,
      image: null,
    };

    prismaMock.account.findUnique.mockResolvedValue(null);
    prismaMock.session.findUnique.mockResolvedValue({
      sessionToken: "sess-active-google",
      userId: googleUser.id,
      expires: futureExpiry(),
      user: googleUser,
    });
    prismaMock.user.findUnique.mockResolvedValue(null);

    const callbackRes = await runGithubOAuthCallback({
      existingSessionCookie: "authjs.session-token=sess-active-google",
    });

    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.get("location")).toBe(
      "http://localhost:3000/signin?error=OAuthAccountNotLinked",
    );
    expect(prismaMock.account.create).not.toHaveBeenCalled();
  });

  it("rejects linking an account owned by another user when a session is active, using __Secure- cookie", async () => {
    const googleUser = {
      id: "user-google",
      name: "Google Owner",
      email: "owner@gmail.com",
      emailVerified: null,
      image: null,
    };

    prismaMock.account.findUnique.mockResolvedValue({ userId: "user-other" });
    prismaMock.session.findUnique.mockResolvedValue({
      sessionToken: "sess-secure-google",
      userId: googleUser.id,
      expires: futureExpiry(),
      user: googleUser,
    });

    const callbackRes = await runGithubOAuthCallback({
      existingSessionCookie: "__Secure-authjs.session-token=sess-secure-google",
    });

    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.get("location")).toBe(
      "http://localhost:3000/signin?error=OAuthAccountNotLinked",
    );
    expect(prismaMock.account.create).not.toHaveBeenCalled();
  });

  it("allows re-authentication for the same user's already-linked account", async () => {
    const githubUser = {
      id: "user-github",
      name: "GitHub Owner",
      email: "owner@outlook.com",
      emailVerified: null,
      image: null,
    };

    prismaMock.account.findUnique.mockResolvedValue({ userId: githubUser.id, user: githubUser });
    prismaMock.session.findUnique.mockResolvedValue({
      sessionToken: "sess-active-gh",
      userId: githubUser.id,
      expires: futureExpiry(),
      user: githubUser,
    });
    prismaMock.user.findUnique.mockResolvedValue(githubUser);

    const callbackRes = await runGithubOAuthCallback({
      existingSessionCookie: "authjs.session-token=sess-active-gh",
    });

    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.get("location")).toBe("http://localhost:3000/workbench");
    expect(prismaMock.account.create).not.toHaveBeenCalled();
  });

  it("ignores expired session cookies and proceeds with normal sign-in", async () => {
    const newUser = {
      id: "user-new-gh",
      name: "GitHub Owner",
      email: "owner@outlook.com",
      emailVerified: null,
      image: null,
    };

    prismaMock.account.findUnique.mockResolvedValue(null);
    prismaMock.session.findUnique.mockResolvedValue({
      sessionToken: "sess-expired",
      userId: "user-other",
      expires: new Date(Date.now() - 60_000),
      user: { id: "user-other", email: "other@gmail.com", emailVerified: null, image: null },
    });
    prismaMock.user.findUnique.mockResolvedValue(null);
    prismaMock.user.create.mockResolvedValue(newUser);
    prismaMock.account.create.mockResolvedValue({});
    prismaMock.session.create.mockResolvedValue({
      sessionToken: "sess-new",
      userId: newUser.id,
      expires: futureExpiry(),
    });

    const callbackRes = await runGithubOAuthCallback({
      existingSessionCookie: "authjs.session-token=sess-expired",
    });

    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.get("location")).toBe("http://localhost:3000/workbench");
    expect(prismaMock.user.create).toHaveBeenCalledOnce();
    expect(prismaMock.account.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: newUser.id, provider: "github" }),
      }),
    );
  });

  it("redirects OAuthAccountNotLinked to /signin instead of /api/auth/signin without dangerous email linking", async () => {
    const existingGoogleUser = {
      id: "user-google",
      name: "Google Owner",
      email: "owner@outlook.com",
      emailVerified: null,
      image: null,
    };

    prismaMock.account.findUnique.mockResolvedValue(null);
    prismaMock.user.findUnique.mockResolvedValue(existingGoogleUser);

    const callbackRes = await runGithubOAuthCallback({});

    expect(callbackRes.status).toBe(302);
    expect(callbackRes.headers.get("location")).toBe(
      "http://localhost:3000/signin?error=OAuthAccountNotLinked",
    );
    expect(prismaMock.account.create).not.toHaveBeenCalled();
  });

  it("rejects an expired database session and returns no identity", async () => {
    prismaMock.session.findUnique.mockResolvedValueOnce({
      sessionToken: "expired", expires: new Date(0), userId: "former",
      user: { id: "former", email: null },
    });
    const response = await handlers.GET(new NextRequest("http://localhost:3000/api/auth/session", {
      headers: { cookie: "authjs.session-token=expired" },
    }));
    expect(await response.json()).toBeNull();
    expect(prismaMock.session.delete).toHaveBeenCalledWith({ where: { sessionToken: "expired" } });
  });

  it("normalizes DB email in session payload so UI, requireAdmin, and requireVerifiedAdmin compare the same email", async () => {
    vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "  Admin@DriftMap.IN ");
    const dbUser = {
      id: "adm-1",
      name: "Admin",
      surveyCompleted: true,
      email: "  Admin@DriftMap.IN ",
      emailVerified: new Date("2026-11-01T00:00:00.000Z"),
      image: null,
    };

    prismaMock.session.findUnique.mockResolvedValue({
      sessionToken: "sess-admin",
      userId: dbUser.id,
      expires: futureExpiry(),
      user: dbUser,
    });

    // 1. UI /api/auth/session payload receives trimmed + lowercased email
    const sessionRes = await handlers.GET(
      new NextRequest("http://localhost:3000/api/auth/session", {
        headers: { cookie: "authjs.session-token=sess-admin" },
      }),
    );
    const sessionBody = (await sessionRes.json()) as { user?: { id?: string; email?: string | null } };
    expect(sessionBody.user?.email).toBe("admin@driftmap.in");
    expect(sessionBody.user?.id).toBe("adm-1");
    expect(Object.keys(sessionBody).sort()).toEqual(["expires", "user"]);
    expect(sessionBody.user).not.toHaveProperty("emailVerified");
    expect(sessionBody.user).not.toHaveProperty("surveyCompleted");

    // 2. requireAdmin & requireVerifiedAdmin see and verify the exact same normalized email
    headerStore.headers = new Headers({ cookie: "authjs.session-token=sess-admin" });
    prismaMock.user.findUnique.mockResolvedValue(dbUser);

    const adminPrincipal = await requireAdmin();
    const verifiedAdmin = await requireVerifiedAdmin();
    expect(adminPrincipal).toEqual({ userId: "adm-1", email: "admin@driftmap.in" });
    expect(verifiedAdmin).toMatchObject({ ok: true, userId: "adm-1", email: "admin@driftmap.in" });

    // 3. If session email displayed to UI ever disagrees with DB User.email, requireVerifiedAdmin refuses
    prismaMock.session.findUnique.mockResolvedValue({
      sessionToken: "sess-mismatch",
      userId: "adm-1",
      expires: futureExpiry(),
      user: { ...dbUser, email: "ops@driftmap.in" },
    });
    vi.stubEnv("DRIFTMAP_ADMIN_EMAILS", "admin@driftmap.in,ops@driftmap.in");
    headerStore.headers = new Headers({ cookie: "authjs.session-token=sess-mismatch" });
    prismaMock.user.findUnique.mockResolvedValue({ ...dbUser, email: "admin@driftmap.in" });

    const mismatchedResult = await requireVerifiedAdmin();
    expect(mismatchedResult.ok).toBe(false);
    if (!mismatchedResult.ok) {
      expect(mismatchedResult.response.status).toBe(403);
    }
  });

  it("displays a clear message on /signin for ?error=OAuthAccountNotLinked and warns authenticated visitors", async () => {
    const signInWithSearch = SignInPage as (props: {
      searchParams?: Promise<Record<string, string | string[] | undefined>>;
    }) => Promise<ReactNode> | ReactNode;
    const element = await signInWithSearch({
      searchParams: Promise.resolve({ error: "OAuthAccountNotLinked" }),
    });
    const errorHtml = renderToStaticMarkup(element);

    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain("already linked");
    expect(errorHtml).toContain("sign out first");

    useSessionMock.mockReturnValue({
      status: "authenticated",
      data: { user: { id: "u-1", email: "owner@outlook.com" }, expires: futureExpiry().toISOString() },
    });
    const signedInHtml = renderToStaticMarkup(createElement(AuthPage, { mode: "signin" }));
    expect(signedInHtml).toContain("owner@outlook.com");
    expect(signedInHtml).toContain("Sign out");
  });
});
