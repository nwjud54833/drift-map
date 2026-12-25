"use client";

import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import openApiSpec from "@/public/developer/openapi.json";
import { ensureGsapCore, gsap, useGSAP } from "@/lib/motion/gsap-config";
import { MOTION_EASE, MOTION_MEDIA } from "@/lib/motion/presets";
import { CodeBlock } from "./code-block";

function renderInlineCode(text: string) {
  const parts = text.split(/(`[^`]+`)/g);
  return parts.map((part, index) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={index}
          className="rounded border border-white/10 bg-white/[0.06] px-1 py-0.5 font-mono text-[0.9em] text-white"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

interface EndpointSpec {
  id: string;
  method: "GET" | "POST";
  path: string;
  tag: string;
  summary: string;
  description: string;
  scope: string;
  statuses: { code: string; desc: string }[];
  snippets: Record<"curl" | "js" | "python", string>;
}

const ENDPOINTS: EndpointSpec[] = [
  {
    id: "health",
    method: "GET",
    path: "/api/health",
    tag: "Health",
    summary: openApiSpec.paths["/api/health"].get.summary,
    description: openApiSpec.paths["/api/health"].get.description,
    scope: "Public (no auth)",
    statuses: Object.entries(openApiSpec.paths["/api/health"].get.responses).map(([code, r]) => ({
      code,
      desc: "description" in r ? String(r.description) : "",
    })),
    snippets: {
      curl: `curl -sS https://driftmap.in/api/health`,
      js: `const res = await fetch("https://driftmap.in/api/health");\nconst health = await res.json();\nconsole.log(health.status, health.db, health.version);`,
      python: `import json\nfrom urllib.request import urlopen\n\nwith urlopen("https://driftmap.in/api/health", timeout=10) as res:\n    print(json.load(res))`,
    },
  },
  {
    id: "read-baseline",
    method: "GET",
    path: "/api/v1/workspaces/{workspaceId}/baseline",
    tag: "Baselines",
    summary: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/baseline"].get.summary,
    description: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/baseline"].get.description,
    scope: "Bearer read token (legacy ?token= deprecated)",
    statuses: [
      { code: "200", desc: "Selected workspace baseline contract and stored samples." },
      { code: "400", desc: "Invalid workspace UUID." },
      { code: "401", desc: "Missing, expired, revoked, or wrong-scope token." },
      { code: "403", desc: "Feature unavailable on plan or account suspended." },
      { code: "404", desc: "Workspace or baseline snapshot not found." },
      { code: "413", desc: "Serialized baseline exceeds 2 MiB fetch cap." },
      { code: "429", desc: "Rate or quota limit reached (see Retry-After; bearer code is normalized to \"limit\")." },
      { code: "500", desc: "Unexpected server error while loading the workspace baseline." },
      { code: "503", desc: "Accounting or database unavailable." },
    ],
    snippets: {
      curl: `curl -sS \\\n  -H "Accept: application/json" \\\n  -H "Authorization: Bearer $DRIFTMAP_BASELINE_TOKEN" \\\n  "https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/baseline"`,
      js: `import { Workspace } from "driftmap-sdk-local";\n\nconst ws = new Workspace("YOUR_WORKSPACE_ID");\nconst baseline = await ws.read(process.env.DRIFTMAP_BASELINE_TOKEN!);\nconsole.log(baseline.versionLabel, baseline.direction);`,
      python: `from driftmap import Workspace\n\nws = Workspace("YOUR_WORKSPACE_ID", timeout=15)\nbaseline = ws.read(read_token)\nprint(baseline["versionLabel"], baseline["direction"])`,
    },
  },
  {
    id: "promote-baseline",
    method: "POST",
    path: "/api/v1/workspaces/{workspaceId}/baseline",
    tag: "Baselines",
    summary: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/baseline"].post.summary,
    description: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/baseline"].post.description,
    scope: "Bearer promote token",
    statuses: [
      { code: "200", desc: "Baseline snapshot created and promoted." },
      { code: "400", desc: "Invalid workspace ID, body JSON, or unsupported document." },
      { code: "401", desc: "Missing, expired, revoked, or wrong-scope promote token." },
      { code: "403", desc: "Promotion feature unavailable or account suspended." },
      { code: "404", desc: "Workspace not found." },
      { code: "409", desc: "Duplicate or invalid idempotency key / commitSha." },
      { code: "413", desc: "Request body exceeds 4 MiB, document exceeds 2 MiB, or plan `documentBytes` cap reached (`code: \"documentBytes\"`)." },
      { code: "429", desc: "Rate, quota, or snapshot capacity limit reached (bearer code is normalized to \"limit\")." },
      { code: "500", desc: "Unexpected server error while promoting the workspace baseline." },
      { code: "503", desc: "Accounting or database unavailable." },
    ],
    snippets: {
      curl: `curl -sS -X POST \\\n  -H "Accept: application/json" \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer $DRIFTMAP_PROMOTE_TOKEN" \\\n  -H "Idempotency-Key: deploy-2026-12-19" \\\n  -d '{"document":"{\\"id\\":1}","versionLabel":"main 2026-12-19"}' \\\n  "https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/baseline"`,
      js: `import { Workspace } from "driftmap-sdk-local";\n\nconst ws = new Workspace("YOUR_WORKSPACE_ID");\nconst result = await ws.promote(process.env.DRIFTMAP_PROMOTE_TOKEN!, JSON.stringify({ id: 1 }), {\n  versionLabel: "main 2026-12-19",\n  commitSha: "030827cd",\n  actor: "github-actions[bot]",\n});\nconsole.log(result.snapshot.id);`,
      python: `from driftmap import Workspace\n\nws = Workspace("YOUR_WORKSPACE_ID")\nresult = ws.promote(\n    promote_token,\n    '{"id": 1}',\n    version_label="main 2026-12-19",\n    commit_sha="030827cd",\n    actor="github-actions[bot]",\n)\nprint(result["snapshot"]["id"])`,
    },
  },
  {
    id: "badge",
    method: "GET",
    path: "/api/v1/workspaces/{workspaceId}/badge",
    tag: "Sharing",
    summary: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/badge"].get.summary,
    description: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/badge"].get.description,
    scope: "Bearer badge/read token or ?token=",
    statuses: [
      { code: "200", desc: "image/svg+xml status badge showing contract path count." },
      { code: "400", desc: "Invalid workspace UUID." },
      { code: "401", desc: "text/plain for missing/invalid signature, or JSON (code: \"token\") for revoked/expired DB grant." },
      { code: "403", desc: "Feature unavailable or account suspended." },
      { code: "404", desc: "Workspace baseline not found." },
      { code: "429", desc: "Rate limit reached." },
      { code: "503", desc: "Unable to load workspace badge." },
    ],
    snippets: {
      curl: `curl -sS \\\n  -H "Authorization: Bearer $DRIFTMAP_BADGE_TOKEN" \\\n  "https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/badge"`,
      js: `const res = await fetch("https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/badge", {\n  headers: { Authorization: \`Bearer \${process.env.DRIFTMAP_BADGE_TOKEN}\` },\n});\nconsole.log(await res.text());`,
      python: `from urllib.request import Request, urlopen\n\nreq = Request(\n    "https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/badge",\n    headers={"Authorization": f"Bearer {badge_token}"},\n)\nwith urlopen(req, timeout=10) as res:\n    print(res.read().decode("utf-8"))`,
    },
  },
  {
    id: "review",
    method: "GET",
    path: "/api/v1/workspaces/{workspaceId}/review",
    tag: "Sharing",
    summary: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/review"].get.summary,
    description: openApiSpec.paths["/api/v1/workspaces/{workspaceId}/review"].get.description,
    scope: "Bearer review token (header only)",
    statuses: [
      { code: "200", desc: "Snapshot-bound review payload (version 1)." },
      { code: "400", desc: "Invalid workspace UUID." },
      { code: "401", desc: "Missing, expired, revoked, or wrong-scope review token." },
      { code: "403", desc: "Reviews feature unavailable or account suspended." },
      { code: "404", desc: "Workspace or bound review snapshots not found." },
      { code: "413", desc: "Review payload exceeds 4 MiB preview cap." },
      { code: "429", desc: "Rate limit reached." },
      { code: "503", desc: "Unable to load workspace review." },
    ],
    snippets: {
      curl: `curl -sS \\\n  -H "Accept: application/json" \\\n  -H "Authorization: Bearer $DRIFTMAP_REVIEW_TOKEN" \\\n  "https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/review"`,
      js: `const res = await fetch("https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/review", {\n  headers: { Authorization: \`Bearer \${process.env.DRIFTMAP_REVIEW_TOKEN}\` },\n});\nconsole.log(await res.json());`,
      python: `import json\nfrom urllib.request import Request, urlopen\n\nreq = Request(\n    "https://driftmap.in/api/v1/workspaces/YOUR_WORKSPACE_ID/review",\n    headers={"Authorization": f"Bearer {review_token}"},\n)\nwith urlopen(req, timeout=10) as res:\n    print(json.load(res))`,
    },
  },
];

export function ApiReferenceClient() {
  const [selectedId, setSelectedId] = useState(ENDPOINTS[1].id);
  const [lang, setLang] = useState<"curl" | "js" | "python">("curl");
  const detailRef = useRef<HTMLElement>(null);
  const active = ENDPOINTS.find((item) => item.id === selectedId) ?? ENDPOINTS[0];

  useGSAP(
    () => {
      if (!detailRef.current || window.matchMedia(MOTION_MEDIA.reduced).matches) return;
      ensureGsapCore();
      gsap.fromTo(
        detailRef.current,
        { opacity: 0.55, y: 5 },
        { opacity: 1, y: 0, duration: 0.22, ease: MOTION_EASE.snappy, clearProps: "transform,opacity" },
      );
    },
    { dependencies: [selectedId] },
  );

  return (
    <div>
      <nav className="dm-docs-breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden>/</span>
        <Link href="/docs">Docs</Link>
        <span aria-hidden>/</span>
        <span>API Reference</span>
      </nav>

      <div className="dm-docs-tool-header">
        <div>
          <p className="dm-docs-kicker">OpenAPI {openApiSpec.openapi} · Public &amp; M2M</p>
          <h1 className="dm-docs-title">API Reference</h1>
          <p className="dm-docs-lead">
            Supported public health and workspace-scoped bearer-token endpoints. Browser-session routes (workspace CRUD, saved diffs, billing, notifications, and admin) are intentionally excluded.
          </p>
        </div>
        <div className="dm-docs-related" style={{ marginTop: 0 }}>
          <a href="/developer/openapi.json" download>Download openapi.json</a>
          <a href="/developer/postman.json" download>Download postman.json</a>
        </div>
      </div>

      <div className="dm-docs-callout" data-tone="security" role="note">
        <strong>Synthetic explorer only</strong>
        <p>This page displays static schema documentation and placeholder code snippets. It never executes live requests and never accepts real tokens.</p>
      </div>

      <div className="dm-docs-api-grid" style={{ marginTop: 18 }}>
        <div className="dm-docs-endpoint-list" role="group" aria-label="Supported endpoints">
          {ENDPOINTS.map((ep) => (
            <button
              key={ep.id}
              type="button"
              className="dm-docs-endpoint-btn"
              aria-pressed={ep.id === active.id}
              onClick={() => setSelectedId(ep.id)}
            >
              <span>
                <span className="dm-method-tag" data-method={ep.method}>{ep.method}</span>
                <span className="font-mono text-[11px] text-[#9f9fa9]">{ep.tag}</span>
              </span>
              <span className="dm-docs-endpoint-path">{ep.path}</span>
              <span className="text-xs text-[#a1a1aa]">{ep.summary}</span>
            </button>
          ))}
        </div>

        <article ref={detailRef} className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <span className="dm-method-tag" data-method={active.method}>{active.method}</span>
            <code className="font-mono text-sm text-white break-all">{active.path}</code>
          </div>
          <h2 className="text-2xl font-semibold text-white mb-2">{active.summary}</h2>
          <p className="text-sm leading-6 text-[#c2c2cb] mb-3">{renderInlineCode(active.description)}</p>
          <p className="font-mono text-xs text-[#a1a1aa] mb-5">Auth: {active.scope}</p>

          <div className="dm-docs-toolbar" style={{ justifyContent: "space-between" }}>
            <span className="font-mono text-xs uppercase tracking-[0.1em] text-[#a1a1aa]">Example request</span>
            <div className="inline-flex gap-1" role="group" aria-label="Snippet language">
              <button type="button" className="dm-docs-pill-btn" aria-pressed={lang === "curl"} onClick={() => setLang("curl")}>cURL</button>
              <button type="button" className="dm-docs-pill-btn" aria-pressed={lang === "js"} onClick={() => setLang("js")}>JS / TS</button>
              <button type="button" className="dm-docs-pill-btn" aria-pressed={lang === "python"} onClick={() => setLang("python")}>Python</button>
            </div>
          </div>

          <CodeBlock code={active.snippets[lang]} language={lang === "curl" ? "sh" : lang === "js" ? "ts" : "python"} />

          <h3 className="text-base font-semibold text-white mt-6 mb-2">Status codes</h3>
          <div className="dm-docs-table-wrap">
            <table className="dm-docs-table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Meaning</th>
                </tr>
              </thead>
              <tbody>
                {active.statuses.map((row) => (
                  <tr key={row.code}>
                    <td className="font-mono text-xs">{row.code}</td>
                    <td>{renderInlineCode(row.desc)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      </div>
    </div>
  );
}
