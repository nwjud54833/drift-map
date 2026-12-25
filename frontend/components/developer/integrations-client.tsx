"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import integrationsData from "@/lib/developer/integrations.json";
import { ACTION_PIN_SHA } from "@/lib/developer/docs-content";
import { ensureGsapCore, gsap, useGSAP } from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";
import { CodeBlock } from "./code-block";

interface IntegrationItem {
  id: string;
  name: string;
  type: string;
  description: string;
  file: string;
  code: string;
}

const INTEGRATIONS = integrationsData as IntegrationItem[];
const TYPES = ["All", "Native", "CI template", "Webhook", "Collection"] as const;

export function IntegrationsClient() {
  const [selectedType, setSelectedType] = useState<(typeof TYPES)[number]>("All");
  const gridRef = useRef<HTMLDivElement>(null);
  const visible = selectedType === "All" ? INTEGRATIONS : INTEGRATIONS.filter((item) => item.type === selectedType);

  useGSAP(
    () => {
      if (!gridRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      const cards = gridRef.current.querySelectorAll(".dm-docs-int-card");
      if (cards.length) {
        gsap.fromTo(
          cards,
          { opacity: 0.45, y: 8 },
          { opacity: 1, y: 0, duration: 0.28, stagger: 0.03, ease: MOTION_EASE.primary, clearProps: "transform,opacity" },
        );
      }
    },
    { scope: gridRef, dependencies: [selectedType] },
  );

  return (
    <div>
      <nav className="dm-docs-breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden>/</span>
        <Link href="/docs">Docs</Link>
        <span aria-hidden>/</span>
        <span>Integrations</span>
      </nav>

      <div className="dm-docs-tool-header">
        <div>
          <p className="dm-docs-kicker">CI/CD · Webhooks · Postman</p>
          <h1 className="dm-docs-title">Integrations</h1>
          <p className="dm-docs-lead">
            Add DriftMap contract gates to every pull request and send SSRF-safe HTTPS notifications. The GitHub Action snippet uses a verified immutable commit SHA.
          </p>
        </div>
        <Link href="/workbench" className="dm-docs-cta" style={{ marginBottom: 0 }}>
          Issue workspace tokens →
        </Link>
      </div>

      <div className="dm-docs-callout" data-tone="info" role="note">
        <strong>Verified immutable GitHub Action pin</strong>
        <p>
          GitHub Actions example pins to <code>nwjud54833/drift-map@{ACTION_PIN_SHA}</code> (verified to include <code>action.yml</code>). Store promotion tokens only in protected branch environments.
        </p>
      </div>

      <div className="dm-docs-toolbar" role="group" aria-label="Filter integrations">
        {TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className="dm-docs-pill-btn"
            aria-pressed={selectedType === type}
            onClick={() => setSelectedType(type)}
          >
            {type}
          </button>
        ))}
      </div>

      <div ref={gridRef} className="dm-docs-int-grid">
        {visible.map((item) => (
          <article key={item.id} className="dm-docs-int-card">
            <span className="dm-docs-badge-type">{item.type}</span>
            <h2>{item.name}</h2>
            <p>{item.description}</p>
            <CodeBlock
              code={item.code}
              language={item.id === "jenkins" ? "groovy" : item.id === "postman" ? "text" : "yaml"}
              label={item.file}
            />
          </article>
        ))}
      </div>
    </div>
  );
}
