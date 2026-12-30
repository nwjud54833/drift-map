"use client";

import { ContractTerrain } from "@/components/driftmap/contract-terrain";
import { PageMotion } from "@/components/motion/page-motion";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { DriftMapLogo } from "@/components/brand/driftmap-logo";
import { AuthProviderButtons } from "./google-auth-button";
import { Spinner } from "@/components/ui/spinner";
import { getAuthErrorMessage } from "@/lib/auth/email";
import { rememberWorkbenchLink } from "@/lib/auth/workbench-return";

export function AuthPage({ mode, errorCode, callbackUrl }: { callbackUrl?: string; mode: "signin" | "signup"; errorCode?: string | null }) {
  const { data: session, status } = useSession();
  const isSignUp = mode === "signup";
  const title = isSignUp ? "Create your DriftMap account" : "Sign in to DriftMap";
  const description = isSignUp
    ? "Use Google or GitHub to get started in the Workbench."
    : "Continue with Google or GitHub to open the Workbench.";
  const errorMessage = getAuthErrorMessage(errorCode);
  const signedInEmail = session?.user?.email;

  return (
    <PageMotion variant="auth">
      <main className="auth-page">
      <div className="auth-map"><ContractTerrain /></div>
      <header className="auth-header">
        <Link href="/" className="auth-back-link">
          <ArrowLeft size={14} className="auth-back-icon" aria-hidden="true" />
          <span>Back to DriftMap</span>
        </Link>
      </header>

      {/* Centered auth card */}
      <section className="auth-panel" aria-labelledby="auth-page-title">
        {/* Brand mark */}
        <div className="auth-brand-row">
          <DriftMapLogo size={28} className="auth-brand-logo shrink-0" />
          <span className="auth-brand-wordmark">DRIFTMAP</span>
        </div>

        {/* Heading section */}
        <div className="auth-panel-heading">
          <span className="auth-kicker">{isSignUp ? "CLOUD ACCESS" : "WELCOME BACK"}</span>
          <h1 id="auth-page-title">{title}</h1>
          <p>{description}</p>
        </div>

        {errorMessage && (
          <p className="auth-inline-error" role="alert">
            {errorMessage}
          </p>
        )}

        {/* Provider buttons */}
        {status === "loading" ? (
          <div className="auth-loading ui-spinner-inline" role="status" aria-live="polite">
            <Spinner variant="flow" size={12} />
            <span>Checking session…</span>
          </div>
        ) : status === "authenticated" ? (
          <div className="auth-provider-list">
            <div className="auth-loading" role="status">
              Signed in as {signedInEmail ?? "your account"}. Sign out first to switch accounts.
            </div>
            <button
              type="button"
              className="auth-provider-button auth-btn-github"
              onClick={() => void signOut({ redirectTo: "/signin" })}
            >
              <span>Sign out</span>
            </button>
          </div>
        ) : (
          <AuthProviderButtons callbackUrl={callbackUrl} beforeSignIn={callbackUrl ? undefined : rememberWorkbenchLink} />
        )}

        {/* Trust note + get started */}
        <div className="auth-footer-section">
          <div className="auth-trust-note">
            <ShieldCheck size={16} className="auth-trust-icon" aria-hidden="true" />
            <span>Local workspaces stay in this browser. Cloud workspaces are linked to your account.</span>
          </div>
          <p className="auth-switch">
            {isSignUp ? "Already have an account?" : "New to DriftMap?"}
            {" "}
            <Link href={isSignUp ? "/signin" : "/signup"} onClick={(event) => {
              if (!window.location.hash) return;
              event.preventDefault();
              window.location.assign((isSignUp ? "/signin" : "/signup") + window.location.hash);
            }}>
              {isSignUp ? "Sign in" : "Get started"} <span aria-hidden="true">→</span>
            </Link>
          </p>
        </div>
      </section>

      {/* Legal footer */}
      <footer className="auth-legal-footer">
        <span>© 2026 DriftMap Inc.</span>
        <div className="auth-legal-links">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </div>
      </footer>
    </main>
    </PageMotion>
  );
}
