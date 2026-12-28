"use client";

import { ContractTerrain } from "@/components/driftmap/contract-terrain";
import { PageMotion } from "@/components/motion/page-motion";
import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { signOut, useSession } from "next-auth/react";
import { DriftMapLogo } from "@/components/brand/driftmap-logo";
import { AuthProviderButtons } from "./google-auth-button";
import { getAuthErrorMessage } from "@/lib/auth/email";
import { browserPreferenceStorage, writeWorkbenchMode } from "@/lib/workbench/preferences";

/* ── Inline SVG icons matching the design file ────────────────────────── */

function TerminalIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" fill="none">
      <rect x="2" y="2.75" width="12" height="10.5" rx="2" stroke="currentColor" strokeWidth="1.3" />
      <path d="M5 6.75L7 8.5L5 10.25" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.5 10.25H11" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export function AuthPage({ mode, errorCode, callbackUrl }: { callbackUrl?: string; mode: "signin" | "signup"; errorCode?: string | null }) {
  const { data: session, status } = useSession();
  const isSignUp = mode === "signup";
  const title = isSignUp ? "Create your DriftMap account" : "Sign in to DriftMap";
  const description = isSignUp
    ? "Start saving workspaces and contract analysis in the cloud."
    : "Continue with Google or GitHub to access cloud workspaces.";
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
          <div className="auth-loading" role="status" aria-live="polite">Checking session…</div>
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
          <AuthProviderButtons callbackUrl={callbackUrl} beforeSignIn={() => writeWorkbenchMode(browserPreferenceStorage(), "cloud")} />
        )}

        {/* Divider */}
        <div className="auth-divider"><span>OR</span></div>

        {/* Continue locally card-button */}
        <Link
          href="/workbench"
          onClick={() => writeWorkbenchMode(browserPreferenceStorage(), "local")}
          className="auth-local-card"
        >
          <div className="auth-local-main">
            <div className="auth-local-icon">
              <TerminalIcon className="auth-local-terminal" />
            </div>
            <div className="auth-local-copy">
              <div className="auth-local-title">
                Continue locally
              </div>
              <p className="auth-local-subtitle">
                Zero-account browser workspace · Data stays on device
              </p>
            </div>
          </div>
          <span className="auth-local-arrow" aria-hidden="true">→</span>
        </Link>

        {/* Trust note + get started */}
        <div className="auth-footer-section">
          <div className="auth-trust-note">
            <ShieldCheck size={16} className="auth-trust-icon" aria-hidden="true" />
            <span>Sign-in associates your cloud workspace with your account.</span>
          </div>
          <p className="auth-switch">
            {isSignUp ? "Already have an account?" : "New to DriftMap?"}
            {" "}
            <Link href={isSignUp ? "/signin" : "/signup"}>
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
