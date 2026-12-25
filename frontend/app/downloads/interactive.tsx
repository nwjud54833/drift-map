"use client";

import { Check, Copy, Terminal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ensureGsapCore, gsap, useGSAP } from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";
import {
  archiveInstall,
  examples,
  install,
  registry,
  rules,
  workflow,
} from "@/lib/downloads/commands";
import manifest from "@/lib/downloads/manifest.json";

export function CopyLine({ value, label }: { value: string; label: string }) {
  const [state, setState] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const statusRef = useRef<HTMLSpanElement>(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  useGSAP(
    () => {
      if (!state || !statusRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      gsap.fromTo(
        statusRef.current,
        { opacity: 0, y: 4, scale: 0.96 },
        { opacity: 1, y: 0, scale: 1, duration: 0.18, ease: MOTION_EASE.primary, clearProps: "transform,opacity" },
      );
    },
    { dependencies: [state] },
  );
  async function copy() {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setState("Copied");
    } catch {
      setState("Select and copy the text manually.");
    }
    timer.current = setTimeout(() => setState(""), 3200);
  }
  return (
    <div className="dl-copy">
      <code>{value}</code>
      <button
        type="button"
        onClick={copy}
        aria-label={"Copy " + label}
        title={"Copy " + label}
      >
        {state === "Copied" ? <Check size={16} /> : <Copy size={16} />}
      </button>
      <span ref={statusRef} role="status">{state}</span>
    </div>
  );
}

export function TerminalDemo({ compact = false }: { compact?: boolean }) {
  const [index, setIndex] = useState(compact ? 2 : 0);
  const outputRef = useRef<HTMLDivElement>(null);
  const demo = examples[index];
  const command = "npx driftmap-cli " + demo.args;

  useGSAP(
    () => {
      if (!outputRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      gsap.fromTo(
        outputRef.current,
        { opacity: 0.35, y: 5 },
        { opacity: 1, y: 0, duration: 0.22, ease: MOTION_EASE.snappy, clearProps: "transform,opacity" },
      );
    },
    { dependencies: [index] },
  );

  return (
    <div className="dl-console">
      <div className="dl-console-top">
        <Terminal size={15} aria-hidden />
        Example output<span>exit {demo.exit}</span>
      </div>
      <div className="dl-modes" role="group" aria-label="Comparison example">
        {examples
          .slice(0, compact ? 3 : examples.length)
          .map(({ label }, i) => (
            <button
              type="button"
              key={label}
              aria-pressed={index === i}
              onClick={() => setIndex(i)}
            >
              {label}
            </button>
          ))}
      </div>
      <div ref={outputRef} key={index} className="dl-output" aria-live="polite">
        <CopyLine value={command} label="example command" />
        <div className={"dl-result " + demo.severity}>
          <b>{demo.severity === "safe" ? "pass" : demo.severity}</b>{" "}
          {demo.result}
        </div>
        {!compact && (
          <>
            <p>{demo.note}</p>
            {demo.label === "Rules" && (
              <CopyLine value={rules} label="rules.json" />
            )}
          </>
        )}
      </div>
    </div>
  );
}

const systems = ["Windows", "macOS", "Linux"];
export function Installation() {
  const [active, setActive] = useState(0);
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const panelRef = useRef<HTMLDivElement>(null);

  useGSAP(
    () => {
      if (!panelRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      gsap.fromTo(
        panelRef.current,
        { opacity: 0.4, y: 6 },
        { opacity: 1, y: 0, duration: 0.24, ease: MOTION_EASE.primary, clearProps: "transform,opacity" },
      );
    },
    { dependencies: [active] },
  );

  return (
    <>
      <div className="dl-tabs" role="tablist" aria-label="Operating system">
        {systems.map((system, i) => (
          <button
            type="button"
            key={system}
            id={"tab-" + i}
            ref={(el) => {
              refs.current[i] = el;
            }}
            role="tab"
            aria-selected={active === i}
            aria-controls="install-panel"
            tabIndex={active === i ? 0 : -1}
            onClick={() => setActive(i)}
            onKeyDown={(event) => {
              const next = (
                {
                  ArrowRight: (i + 1) % 3,
                  ArrowLeft: (i + 2) % 3,
                  Home: 0,
                  End: 2,
                } as Record<string, number>
              )[event.key];
              if (next !== undefined) {
                event.preventDefault();
                setActive(next);
                refs.current[next]?.focus();
              }
            }}
          >
            {system}
          </button>
        ))}
      </div>
      <div
        ref={panelRef}
        id="install-panel"
        role="tabpanel"
        aria-labelledby={"tab-" + active}
        tabIndex={0}
        key={active}
      >
        <p>
          Open {["PowerShell", "Terminal on macOS", "a Linux shell"][active]} in
          your project. Check Node.js and npm first. Choose one installation
          method.
        </p>
        <CopyLine
          value={
            "node --version" + (active === 0 ? "\n" : " && ") + "npm --version"
          }
          label="version check"
        />
        <h3>Project install · npm</h3>
        <CopyLine value={install} label="npm install" />
        <p>
          Run <code>npx driftmap-cli compare old.json new.json</code> in that
          project.
        </p>
        <h3>One comparison · npx</h3>
        <CopyLine
          value={"npx " + registry + " compare old.json new.json"}
          label="npx command"
        />
        <p>
          Run without a project install. The first run may prompt you to fetch
          the package.
        </p>
        <h3>Downloaded package · local build</h3>
        <p>
          Place the archive in your project folder. Verify its SHA-256 against
          the digest above before installing.
        </p>
        <CopyLine
          value={
            [
              "Get-FileHash -Algorithm SHA256 .\\",
              "shasum -a 256 ./",
              "sha256sum ./",
            ][active] + manifest.cli.name
          }
          label="checksum command"
        />
        <CopyLine value={archiveInstall} label="local install" />
        <p>
          This newer <code>v{manifest.cli.version}</code> archive supports{" "}
          <code>diff</code>, <code>compare</code> and <code>--config</code>. The
          currently published npm release (<code>{registry}</code>) uses{" "}
          <code>compare</code> and lacks rule overrides.
        </p>
      </div>
      <details id="github-actions">
        <summary>GitHub Actions</summary>
        <p>
          Save as <code>.github/workflows/contracts.yml</code>. Commit both
          example files under <code>contracts/</code>. The action needs access
          to the repository and a writable pull request token for comments.
          Forks can have read-only tokens. Use public-safe samples because the
          report can include a review link.
        </p>
        <CopyLine value={workflow} label="GitHub Actions workflow" />
      </details>
    </>
  );
}
