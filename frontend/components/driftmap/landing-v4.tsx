"use client";

import Link from "next/link";
import { useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { ArrowRight, Terminal } from "lucide-react";
import { useSpatialUIStore } from "@/stores/spatial-ui-store";
import { submitEarlyAccessRequest } from "@/lib/client/early-access";
import { getProCheckoutUrl } from "@/lib/client/pro-checkout";
import { DriftMapLogo } from "@/components/brand/driftmap-logo";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import { CodeBlockReveal } from "@/components/motion/code-block-reveal";
import { CliInstallSnippet } from "./cli-install-snippet";

function Workflow() {
  return <>
    <ScrollReveal selector="[data-motion-item]" distance={18} stagger={0.07}>
      <section id="how" className="atlas-section">
        <div data-motion-item><div className="atlas-label">01 / How it works</div><h2>From payload to<br/>consumer impact.</h2></div>
        <div className="atlas-steps">
          <div data-motion-item><h3>Infer the contract</h3><p>Start with a baseline and a candidate. DriftMap infers field types, presence and nullability from JSON samples, or reads a supported OpenAPI 3.0 or 3.1 contract.</p></div>
          <div data-motion-item><h3>Compare by path</h3><p>DriftMap matches fields by JSON pointer, grouping array items under <code>{"/*"}</code>. Choose request, response or event direction to check compatibility.</p></div>
          <div data-motion-item><h3>Inspect the evidence</h3><p>Select a breaking, warning, safe or info finding to review the rule and evidence. For example, dropping a required currency field can leave a payment consumer unable to interpret the amount.</p></div>
          <details id="limits" data-motion-item><summary>What are the limits of inference?</summary><p>Samples only describe observed values. A missing example can hide an optional field, and a structural comparison cannot detect a change in business meaning.</p></details>
        </div>
      </section>
    </ScrollReveal>
    <ScrollReveal selector="[data-motion-item]" distance={18} stagger={0.07}>
      <section id="capabilities" className="atlas-section">
        <div data-motion-item><div className="atlas-label">02 / CLI &amp; GitHub Actions</div><h2>Check every<br/>pull request.</h2></div>
        <div className="atlas-steps">
          <h3 data-motion-item><Terminal size={18}/> Run a local diff</h3>
          <CodeBlockReveal>
            <CliInstallSnippet />
          </CodeBlockReveal>
          <p data-motion-item>Use the DriftMap GitHub Action to compare a candidate with a baseline in CI. Set <code>fail-on</code> to <code>breaking</code> or <code>warning</code> to fail the check at your threshold.</p>
          <Link data-motion-item href="/workbench" className="nl">Configure CI in Workbench →</Link>
        </div>
      </section>
    </ScrollReveal>
  </>;
}

export function PricingSection({ onOpenWorkbench }: { onOpenWorkbench: () => void }) {
  const checkoutUrl = getProCheckoutUrl();
  const [email, setEmail] = useState("");
  const [githubOrg, setGithubOrg] = useState("");
  const [repositoryCount, setRepositoryCount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  async function requestEarlyAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage("");
    const result = await submitEarlyAccessRequest({
      email,
      githubOrg,
      ...(repositoryCount ? { repositoryCount: Number(repositoryCount) } : {}),
    });
    setSubmitting(false);
    if (result.ok) {
      setSubmitted(true);
      setMessage("Request received. Your email is saved for Team Cloud early access.");
    } else {
      setMessage(result.message);
    }
  }

  return <ScrollReveal selector="[data-motion-item]" distance={18} stagger={0.07}>
    <section className="atlas-section" id="team">
      <div data-motion-item>
        <div id="team-ci-cloud" className="atlas-label">03 / Workspaces</div>
        <h2>Work locally.<br/>Sync when ready.</h2>
        <p>Local workspaces use IndexedDB in your browser. Cloud sync sends workspace data to DriftMap for storage under your account.</p>
        <Link href="/workbench" className="nl" onClick={onOpenWorkbench}>Open the workbench →</Link>
        <Link href="/privacy" className="nl">Privacy policy →</Link>
      </div>
      <div className="atlas-steps" data-motion-item>
        <h3>Team CI Cloud · Early access</h3>
        <p>Sign in to review changes with invited teammates. Join the waitlist for shared default-branch baselines and automatic PR comparisons.</p>
        {checkoutUrl && <a className="btn bp" href={checkoutUrl} target="_blank" rel="noopener noreferrer">Upgrade to Team CI Cloud ↗</a>}
        {!submitted && <form aria-label="Request Team Cloud early access" onSubmit={requestEarlyAccess} noValidate>
          <label>Email<input type="email" name="email" required autoComplete="email" maxLength={254} placeholder="you@company.com" value={email} onChange={e=>setEmail(e.target.value)} /></label>
          <label>GitHub org (optional)<input name="githubOrg" maxLength={39} placeholder="acme" value={githubOrg} onChange={e=>setGithubOrg(e.target.value)} /></label>
          <label>Repositories (optional)<input type="number" name="repositoryCount" min={1} max={100000} step={1} placeholder="12" value={repositoryCount} onChange={e=>setRepositoryCount(e.target.value)} /></label>
          <button className="btn bp" disabled={submitting}>{submitting ? "Sending…" : "Request Early Access"}</button>
        </form>}
        {message && <p role="status" data-level={submitted ? "safe" : "warning"}>{message}</p>}
        <Link href="/pricing" className="nl">Compare plans and pricing →</Link>
        <Link href="/signin" className="nl">Sign in for Cloud Workspace Sync</Link>
      </div>
    </section>
  </ScrollReveal>;
}

const SECTION_LINK_CLASS = "nl";
const FOOTER_BUTTON_STYLE: CSSProperties = {
  background: "none",
  border: 0,
  padding: 0,
  cursor: "pointer",
  fontFamily: "inherit",
};

export function SiteFooter({ onOpenWorkbench, onLaunchGraph }: {
  onOpenWorkbench: () => void;
  onLaunchGraph: () => void;
}) {
  const openCommandPalette = useSpatialUIStore((state) => state.openCommandPalette);
  const openModal = useSpatialUIStore((state) => state.openModal);

  return (
    <footer className="w">
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10, fontWeight: 600, fontSize: 15, color: "var(--text-primary)" }}>
          <DriftMapLogo size={28} className="shrink-0" />
          <span>DriftMap</span>
        </div>
        <div style={{ marginTop: 4, fontSize: 13, color: "var(--text-tertiary)" }}>API contract testing</div>
        {process.env.NEXT_PUBLIC_SHOW_LISTING_LINK === "on" && (
          <a
            className={SECTION_LINK_CLASS}
            href="https://sellmicrosaas.com/listing/https-driftmap-in-saas/"
            target="_blank"
            rel="noopener noreferrer"
            style={{ display: "inline-block", marginTop: 8, fontSize: 12 }}
          >
            Listed on Sell Micro SaaS
          </a>
        )}
      </div>
      <nav style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "center" }} aria-label="Footer">
        <Link className={SECTION_LINK_CLASS} href="/">Landing</Link>
        <button type="button" className={SECTION_LINK_CLASS} style={FOOTER_BUTTON_STYLE} onClick={onOpenWorkbench}>Workbench</button>
        <Link className={SECTION_LINK_CLASS} href="/downloads">Downloads</Link>
        <button type="button" className={SECTION_LINK_CLASS} style={FOOTER_BUTTON_STYLE} onClick={onLaunchGraph}>3D force graph</button>
        <button type="button" className={SECTION_LINK_CLASS} style={FOOTER_BUTTON_STYLE} onClick={openCommandPalette}>Command (⌘K)</button>
        <button type="button" className={SECTION_LINK_CLASS} style={FOOTER_BUTTON_STYLE} onClick={() => openModal("tokens")}>Design tokens</button>
        <Link className={SECTION_LINK_CLASS} href="/docs">Docs</Link>
        <Link className={SECTION_LINK_CLASS} href="/privacy">Privacy</Link>
        <Link className={SECTION_LINK_CLASS} href="/terms">Terms</Link>
      </nav>
    </footer>
  );
}

export function LandingV4({ faq, scene, visualizer }: { faq?: ReactNode; scene?: ReactNode; visualizer?: ReactNode } = {}) {
  const setCenterMode = useSpatialUIStore(state => state.setCenterMode);
  function enter(graph = false) {
    setCenterMode(graph ? "graph" : "table");
    window.location.assign(graph ? "/workbench?view=graph" : "/workbench");
  }
  return <div className="dm-landing">
    <main>
      {scene}
      {visualizer}
      <Workflow />
      <PricingSection onOpenWorkbench={() => setCenterMode("table")} />
      {faq && <ScrollReveal selector="#faq article" distance={14} stagger={0.05}>{faq}</ScrollReveal>}
      <ScrollReveal distance={16}>
        <section className="atlas-close"><h2>Compare your first payloads.</h2>
          <Link href="/workbench" className="btn bp" onClick={() => setCenterMode("table")}>Open the workbench <ArrowRight size={16}/></Link>
        </section>
      </ScrollReveal>
    </main>
    <SiteFooter onOpenWorkbench={() => enter()} onLaunchGraph={() => enter(true)} />
  </div>;
}

export default LandingV4;
