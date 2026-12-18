"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import examplesData from "@/lib/developer/examples.json";
import { compare, filter, render, DriftError } from "@/lib/developer/engine";
import type { ChangeSeverity, ContractDirection } from "@/lib/contract/types";
import { CodeBlock } from "./code-block";

interface ExampleItem {
  name: string;
  baseline: string;
  candidate: string;
}

const EXAMPLES = examplesData as ExampleItem[];
const DIRECTIONS: readonly ContractDirection[] = ["response", "request", "event"];
const SEVERITIES: readonly ("all" | ChangeSeverity)[] = ["all", "breaking", "warning", "safe", "info"];

export function PlaygroundClient() {
  const [selectedName, setSelectedName] = useState(EXAMPLES[0]?.name ?? "");
  const [baseline, setBaseline] = useState(EXAMPLES[0]?.baseline ?? "{}");
  const [candidate, setCandidate] = useState(EXAMPLES[0]?.candidate ?? "{}");
  const [direction, setDirection] = useState<ContractDirection>("response");
  const [rulesText, setRulesText] = useState("{}");
  const [severityFilter, setSeverityFilter] = useState<"all" | ChangeSeverity>("all");
  const [exportFormat, setExportFormat] = useState<"json" | "markdown">("markdown");

  function loadExample(name: string) {
    const match = EXAMPLES.find((item) => item.name === name);
    if (!match) return;
    setSelectedName(match.name);
    setBaseline(match.baseline);
    setCandidate(match.candidate);
  }

  const evaluation = useMemo(() => {
    let parsedRules: Record<string, ChangeSeverity> = {};
    const trimmedRules = rulesText.trim();
    if (trimmedRules) {
      let decoded: unknown;
      try {
        decoded = JSON.parse(trimmedRules);
      } catch {
        return { ok: false as const, error: "Rules JSON could not be parsed. Expected an object like {\"RULE_REQUIRED_FIELD_REMOVED\":\"warning\"}." };
      }
      if (!decoded || typeof decoded !== "object" || Array.isArray(decoded)) {
        return { ok: false as const, error: "Rules must be a JSON object mapping known RULE_* IDs to severities." };
      }
      parsedRules = decoded as Record<string, ChangeSeverity>;
    }
    try {
      const report = compare(baseline, candidate, { direction, rules: parsedRules });
      const visible = severityFilter === "all" ? report.changes : filter(report, severityFilter);
      const rendered = render(report, exportFormat);
      return { ok: true as const, report, visible, rendered };
    } catch (error) {
      if (error instanceof DriftError) {
        return { ok: false as const, error: error.message };
      }
      return { ok: false as const, error: "Unable to compare documents." };
    }
  }, [baseline, candidate, direction, rulesText, severityFilter, exportFormat]);

  return (
    <div>
      <nav className="dm-docs-breadcrumb" aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        <span aria-hidden>/</span>
        <Link href="/docs">Docs</Link>
        <span aria-hidden>/</span>
        <span>Playground</span>
      </nav>

      <div className="dm-docs-tool-header">
        <div>
          <p className="dm-docs-kicker">Interactive · Local-only</p>
          <h1 className="dm-docs-title">Contract Diff Playground</h1>
          <p className="dm-docs-lead">
            Compare JSON payloads or OpenAPI 3.0 YAML directly in your browser using the real DriftMap engine. Zero data leaves this tab.
          </p>
        </div>
        <Link href="/workbench" className="dm-docs-cta" style={{ marginBottom: 0 }}>
          Open full Workbench →
        </Link>
      </div>

      <div className="dm-docs-toolbar">
        <label htmlFor="playground-preset" className="font-mono text-xs text-[#9f9fa9]">
          Preset:
        </label>
        <select
          id="playground-preset"
          value={selectedName}
          onChange={(event) => loadExample(event.target.value)}
          className="dm-docs-select"
        >
          {EXAMPLES.map((item) => (
            <option key={item.name} value={item.name}>
              {item.name}
            </option>
          ))}
        </select>

        <div className="inline-flex gap-1" role="group" aria-label="Contract direction">
          {DIRECTIONS.map((dir) => (
            <button
              key={dir}
              type="button"
              className="dm-docs-pill-btn"
              aria-pressed={direction === dir}
              onClick={() => setDirection(dir)}
            >
              {dir}
            </button>
          ))}
        </div>
      </div>

      <div className="dm-docs-editor-grid">
        <div className="dm-docs-editor-box">
          <label htmlFor="playground-baseline">
            <span>Baseline document</span>
            <span className="text-[#888]">JSON / OpenAPI 3.0</span>
          </label>
          <textarea
            id="playground-baseline"
            value={baseline}
            onChange={(event) => setBaseline(event.target.value)}
            spellCheck={false}
          />
        </div>

        <div className="dm-docs-editor-box">
          <label htmlFor="playground-candidate">
            <span>Candidate document</span>
            <span className="text-[#888]">JSON / OpenAPI 3.0</span>
          </label>
          <textarea
            id="playground-candidate"
            value={candidate}
            onChange={(event) => setCandidate(event.target.value)}
            spellCheck={false}
          />
        </div>
      </div>

      <div className="dm-docs-editor-box" style={{ marginBottom: 18 }}>
        <label htmlFor="playground-rules">
          <span>Rule severity overrides (optional)</span>
          <a href="/developer/examples/rules.example.json" download className="underline text-[#d4d4dc]">
            Download rules.example.json
          </a>
        </label>
        <textarea
          id="playground-rules"
          style={{ minHeight: 84 }}
          value={rulesText}
          onChange={(event) => setRulesText(event.target.value)}
          spellCheck={false}
        />
      </div>

      {!evaluation.ok ? (
        <div className="dm-docs-callout" data-tone="warning" role="alert">
          <strong>Validation error</strong>
          <p>{evaluation.error}</p>
        </div>
      ) : (
        <>
          <div className="dm-docs-summary-row" aria-label="Diff summary">
            <span className="dm-sev-badge" data-sev="breaking">{evaluation.report.summary.breaking} breaking</span>
            <span className="dm-sev-badge" data-sev="warning">{evaluation.report.summary.warning} warning</span>
            <span className="dm-sev-badge" data-sev="safe">{evaluation.report.summary.safe} safe</span>
            <span className="dm-sev-badge" data-sev="info">{evaluation.report.summary.info} info</span>
          </div>

          <div className="dm-docs-toolbar">
            <span className="font-mono text-xs text-[#9f9fa9]">Filter:</span>
            {SEVERITIES.map((sev) => (
              <button
                key={sev}
                type="button"
                className="dm-docs-pill-btn"
                aria-pressed={severityFilter === sev}
                onClick={() => setSeverityFilter(sev)}
              >
                {sev}
              </button>
            ))}
          </div>

          <div className="dm-docs-table-wrap">
            <table className="dm-docs-table">
              <thead>
                <tr>
                  <th>Severity</th>
                  <th>Pointer</th>
                  <th>Rule</th>
                  <th>Before</th>
                  <th>After</th>
                  <th>Explanation</th>
                </tr>
              </thead>
              <tbody>
                {evaluation.visible.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-[#9f9fa9]">
                      No findings match the current filter.
                    </td>
                  </tr>
                ) : (
                  evaluation.visible.map((change, index) => (
                    <tr key={`${change.pointer}-${change.rule}-${index}`}>
                      <td>
                        <span className="dm-sev-badge" data-sev={change.severity}>
                          {change.severity}
                        </span>
                      </td>
                      <td className="font-mono text-xs">{change.pointer}</td>
                      <td className="font-mono text-xs">{change.rule}</td>
                      <td className="font-mono text-xs">{change.before}</td>
                      <td className="font-mono text-xs">{change.after}</td>
                      <td>{change.explanation}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="dm-docs-section">
            <div className="dm-docs-toolbar" style={{ justifyContent: "space-between" }}>
              <h2 style={{ margin: 0 }}>Export report</h2>
              <div className="inline-flex gap-1" role="group" aria-label="Export format">
                <button
                  type="button"
                  className="dm-docs-pill-btn"
                  aria-pressed={exportFormat === "markdown"}
                  onClick={() => setExportFormat("markdown")}
                >
                  Markdown
                </button>
                <button
                  type="button"
                  className="dm-docs-pill-btn"
                  aria-pressed={exportFormat === "json"}
                  onClick={() => setExportFormat("json")}
                >
                  JSON
                </button>
              </div>
            </div>
            <CodeBlock
              code={evaluation.rendered}
              language={exportFormat}
              label={`report.${exportFormat === "markdown" ? "md" : "json"}`}
            />
          </div>
        </>
      )}

      <section className="dm-docs-section" aria-label="Downloadable fixtures">
        <h2>Download sanitized fixtures</h2>
        <div className="dm-docs-related">
          <a href="/developer/examples/payment-webhook-baseline.json" download>payment-webhook-baseline.json</a>
          <a href="/developer/examples/payment-webhook-candidate.json" download>payment-webhook-candidate.json</a>
          <a href="/developer/examples/openapi-catalog-baseline.yaml" download>openapi-catalog-baseline.yaml</a>
          <a href="/developer/examples/openapi-catalog-candidate.yaml" download>openapi-catalog-candidate.yaml</a>
          <a href="/developer/examples/rules.example.json" download>rules.example.json</a>
        </div>
      </section>
    </div>
  );
}
