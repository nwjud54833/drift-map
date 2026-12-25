"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { ArrowRight, Check, Layers, Box, Boxes, Building2 } from "lucide-react";
import { PageMotion } from "@/components/motion/page-motion";
import { ensureGsapCore, gsap, useGSAP } from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";
import type { Offer } from "@/lib/saas/catalog";
import { labels, type Resource } from "@/lib/saas/policy";
import { planPrice, type Cycle } from "@/lib/saas/prices";

const features = {
  cloud: "Cloud workspaces", ci: "Hosted CI", promotion: "Baseline promotion", reviews: "Shared reviews",
} as const;

export function allowance(plan: Offer, key: Resource) {
  const value = plan.limits[key];
  if (value === "unlimited") return key === "documentBytes" ? "Technical limits" : "Unlimited";
  if (key === "bytes" || key === "documentBytes") {
    if (value >= 1e9 && value % 1e9 === 0) return value / 1e9 + " GB";
    if (value >= 1e6 && value % 1e6 === 0) return value / 1e6 + " MB";
    return value.toLocaleString("en-US") + " B";
  }
  return value.toLocaleString("en-US");
}

type Props = { plans: Offer[]; signedIn: boolean; manual: boolean; mode: "observe" | "off" | "enforce" };

export function Pricing({ plans, signedIn, manual, mode }: Props) {
  const [cycle, setCycle] = useState<Cycle>("monthly");
  const cycleRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const tiersRef = useRef<HTMLElement>(null);
  const placedRef = useRef(false);

  useGSAP(
    () => {
      ensureGsapCore();
      const wrap = cycleRef.current;
      const pill = pillRef.current;
      if (!wrap || !pill) return;

      const place = (animate: boolean) => {
        const activeBtn = wrap.querySelector<HTMLElement>('button[aria-pressed="true"]');
        if (!activeBtn) return;
        const wrapRect = wrap.getBoundingClientRect();
        const btnRect = activeBtn.getBoundingClientRect();
        const x = btnRect.left - wrapRect.left - 3;
        const width = btnRect.width;
        const reduced = window.matchMedia(MOTION_MEDIA.reduced).matches;

        wrap.classList.add("has-glide-pill");
        if (!animate || !placedRef.current || reduced) {
          gsap.set(pill, { x, width, opacity: 1 });
          placedRef.current = true;
        } else {
          gsap.to(pill, { x, width, opacity: 1, duration: 0.24, ease: MOTION_EASE.primary, overwrite: true });
        }
      };

      place(true);
      const observer = new ResizeObserver(() => place(false));
      observer.observe(wrap);

      if (placedRef.current && tiersRef.current && !window.matchMedia(MOTION_MEDIA.reduced).matches) {
        const prices = tiersRef.current.querySelectorAll(".dm-price");
        if (prices.length) {
          gsap.fromTo(
            prices,
            { opacity: 0.45, y: 4 },
            { opacity: 1, y: 0, duration: 0.24, stagger: 0.03, ease: MOTION_EASE.snappy, clearProps: "transform,opacity" },
          );
        }
      }

      return () => observer.disconnect();
    },
    { scope: cycleRef, dependencies: [cycle] },
  );

  return (
    <PageMotion variant="marketing">
    <main className="dm-pricing">
      <header>
        <div>
          <p className="dm-kicker">DRIFTMAP / PRICING</p>
          <h1>Plans &amp; pricing</h1>
          <p>Compare locally for free. Choose a plan for cloud storage and CI.</p>
        </div>
        <div ref={cycleRef} className="dm-cycle" role="group" aria-label="Billing period">
          <span ref={pillRef} className="dm-cycle-pill" aria-hidden="true" />
          {(["monthly", "annual"] as const).map(c =>
            <button key={c} aria-pressed={c === cycle} onClick={() => setCycle(c)}>
              {c === "monthly" ? "Monthly" : "Annual"}
            </button>)}
        </div>
      </header>
      <section ref={tiersRef} className="dm-tiers" aria-label="Cloud plans">
        {plans.map(plan => {
          const free = plan.id === "free";
          const Icon = free ? Box : plan.id === "pro" ? Layers : plan.id === "team" ? Boxes : Building2;
          const price = planPrice(plan, cycle);
          const link = "/billing?cycle=" + cycle + "&plan=" + encodeURIComponent(plan.id) + "#upgrade";
          return <article key={plan.id} data-plan={plan.id}>
            <h2><Icon aria-hidden size={19} />{plan.name}</h2>
            <p className="dm-price">{price ?? "Custom"} {price && <small>{plan.currency} / {cycle === "annual" ? "year" : "month"}</small>}</p>
            <ul>
              <li>{allowance(plan, "comparisons")} comparisons / month</li>
              <li>{plan.features.cloud ? allowance(plan, "workspaces") + " cloud workspaces" : "Local workspaces only"}</li>
              <li>{plan.features.ci ? allowance(plan, "ci") + " hosted CI operations" : "Hosted CI unavailable"}</li>
              <li>{allowance(plan, "bytes")} storage</li>
            </ul>
            {manual || free ? <Link className={plan.id === "pro" ? "btn-geist-primary" : ""}
              href={free ? "/workbench" : signedIn ? link : "/signin?returnTo=" + encodeURIComponent(link)}>
              {free ? "Open Workbench" : !price ? "Request a quote" : "Choose " + plan.name}
              <ArrowRight size={15} aria-hidden />
            </Link> : <span>Requests paused</span>}
          </article>;
        })}
      </section>
      <p className="dm-price-note">Each plan covers one account. {manual ? "Plan changes require approval. No automatic charges." : "Plan changes are paused."}
        {mode === "observe" && " Cloud quotas are advisory during rollout."}</p>
      <h2>Compare plans</h2>
      <p>Local comparisons and offline CLI runs are unlimited. Technical size and abuse protections still apply.</p>
      <div className="dm-plan-table" tabIndex={0} role="region" aria-label="Compare allowances and features">
        <table>
          <thead><tr><th scope="col">Cloud allowances</th>{plans.map(p => <th scope="col" key={p.id}>{p.name}</th>)}</tr></thead>
          <tbody>
            {(Object.keys(labels) as Resource[]).map(key => <tr key={key}>
              <th scope="row">{labels[key]}</th>{plans.map(p => <td key={p.id}>{allowance(p, key)}</td>)}
            </tr>)}
            {(Object.keys(features) as (keyof typeof features)[]).map(key => <tr key={key}>
              <th scope="row">{features[key]}</th>{plans.map(p => <td key={p.id}>
                {p.features[key] && (key !== "promotion" || p.features.ci) ?
                  <><Check size={16} aria-hidden className="mx-auto" /><span className="sr-only">Included</span></> : "Unavailable"}
              </td>)}
            </tr>)}
          </tbody>
        </table>
      </div>
    </main>
    </PageMotion>
  );
}
