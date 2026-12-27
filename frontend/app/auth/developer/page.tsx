import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { inTransaction } from "@/lib/saas/ledger";
import {
  DEVELOPER_CLIENTS,
  isAllowedRedirectUri,
  isDeveloperClientKind,
  isValidCodeChallenge,
  parseScopeParam,
} from "@/lib/developer/identity-policy";
import { listAccessibleWorkspaces } from "@/lib/developer/identity-service";
import { ConsentClient } from "./consent-client";
import "./developer-access.css";

export const metadata = {
  title: "Authorize Developer Tool | DriftMap",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(params: Record<string, string | string[] | undefined>, key: string): string {
  const val = params[key];
  return typeof val === "string" ? val : "";
}

export default async function DeveloperAuthorizePage({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const session = await auth();
  const userId = session?.user?.id;

  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query.set(key, value);
  }
  if (!userId) {
    redirect(`/signin?callbackUrl=${encodeURIComponent("/auth/developer" + (query.toString() ? "?" + query.toString() : ""))}`);
  }

  const workspaces = await inTransaction((tx) => listAccessibleWorkspaces(tx, userId));
  const mode = first(params, "mode") === "device" ? "device" : "pkce";

  if (mode === "device") {
    return (
      <main className="da-shell da-consent-shell">
        <ConsentClient
          mode="device"
          email={session.user?.email ?? session.user?.name ?? "Signed-in account"}
          initialUserCode={first(params, "user_code")}
          workspaces={workspaces.map((w) => ({ id: w.id, name: w.name, role: w.role }))}
        />
      </main>
    );
  }

  const clientKindRaw = first(params, "client_id");
  const redirectUri = first(params, "redirect_uri");
  const codeChallenge = first(params, "code_challenge");
  const codeChallengeMethod = first(params, "code_challenge_method");
  const state = first(params, "state");
  const scopes = parseScopeParam(first(params, "scope"));
  const deviceLabel = first(params, "device_label");
  const platform = first(params, "platform");

  const valid =
    isDeveloperClientKind(clientKindRaw) &&
    isAllowedRedirectUri(redirectUri, clientKindRaw) &&
    isValidCodeChallenge(codeChallenge) &&
    codeChallengeMethod === "S256" &&
    state.length >= 16 &&
    state.length <= 256 &&
    scopes.length > 0;

  if (!valid) {
    return (
      <main className="da-shell da-consent-shell">
        <section className="da-card">
          <div className="da-kicker">Authorization error</div>
          <h1>Invalid authorization request</h1>
          <p className="da-muted">
            The developer tool provided an invalid redirect URI, missing PKCE S256 challenge, or unsupported scope list.
            Restart sign-in from your CLI or VS Code extension.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="da-shell da-consent-shell">
      <ConsentClient
        mode="pkce"
        email={session.user?.email ?? session.user?.name ?? "Signed-in account"}
        clientKind={clientKindRaw}
        clientName={DEVELOPER_CLIENTS[clientKindRaw].name}
        redirectUri={redirectUri}
        codeChallenge={codeChallenge}
        state={state}
        scopes={scopes}
        deviceLabel={deviceLabel || DEVELOPER_CLIENTS[clientKindRaw].name}
        platform={platform || undefined}
        workspaces={workspaces.map((w) => ({ id: w.id, name: w.name, role: w.role }))}
      />
    </main>
  );
}
