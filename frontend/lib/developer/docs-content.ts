import articlesData from "./articles.json";
import { RULE_CATALOG } from "@/lib/driftmap/rule-catalog";

export interface DocCodeBlock {
  label?: string;
  language: string;
  code: string;
}

export interface DocCallout {
  tone: "info" | "warning" | "security";
  title: string;
  body: string;
}

export interface DocTable {
  headers: string[];
  rows: string[][];
}

export interface DocSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  code?: DocCodeBlock;
  table?: DocTable;
  callout?: DocCallout;
}

export interface DocArticleMeta {
  slug: string;
  title: string;
  group: string;
  lead: string;
  detail: string;
}

export interface DocArticle extends DocArticleMeta {
  href: string;
  sections: DocSection[];
  relatedSlugs: string[];
  toolLink?: { label: string; href: string };
}

export const ACTION_PIN_SHA = "dbb47b4fab879e3707e201c4e0b843b86c42ddd8";
export const ACTION_PIN_REF = `nwjud54833/drift-map@${ACTION_PIN_SHA}`;

export const DOC_GROUPS = [
  "Getting started",
  "Core concepts",
  "Workbench",
  "Account and billing",
  "Security",
  "Troubleshooting",
  "Tools",
  "Intelligence",
] as const;

export function docHref(slug: string): string {
  return slug ? `/docs/${slug}` : "/docs";
}

interface ArticleEnrichment {
  sections: DocSection[];
  relatedSlugs?: string[];
  toolLink?: { label: string; href: string };
}

const ENRICHMENTS: Record<string, ArticleEnrichment> = {
  "": {
    toolLink: { label: "Open interactive playground", href: "/docs/playground" },
    relatedSlugs: ["quickstart", "detection", "installation", "cli"],
    sections: [
      {
        id: "overview",
        heading: "What DriftMap compares",
        paragraphs: [
          "DriftMap infers structural API contracts from JSON payload samples or reads OpenAPI 3.0.x or 3.1.x specifications in JSON or YAML. It compares a baseline against a candidate and groups every difference into four severity tiers: breaking, warning, safe, and info.",
        ],
        table: {
          headers: ["Surface", "Runs where", "Account required"],
          rows: [
            ["Docs Playground (/docs/playground)", "Browser only", "No"],
            ["Local Workbench (/workbench)", "Browser + IndexedDB", "Yes"],
            ["Checkout CLI (driftmap-cli)", "Local Node.js 20+ or CI runner", "Only for hosted baseline URLs"],
            ["GitHub Action & Cloud Sync", "CI runner + DriftMap API", "Yes (scoped bearer token)"],
          ],
        },
      },
      {
        id: "contract-studio",
        heading: "Inspect changes in Contract studio",
        paragraphs: [
          "Open Workbench, choose Inputs and select Contract studio. Compare two saved versions, annotate releases in Time machine or declare field dependencies in Impact. The similarity score is advisory. A suggested rename never clears a breaking change.",
          "GraphQL accepts schema definitions and introspection JSON in a separate local editor. The Playground simulates JSON responses without sending requests. Reports omit raw samples but may contain sensitive field names.",
          "Sign in and visit /team for account-bound review invitations. Reviewers see paths and activity. Only owners can access raw samples through the private workspace API."
        ],
      },
      {
        id: "quick-example",
        heading: "Minimal comparison",
        code: {
          label: "Run against two JSON sample files",
          language: "sh",
          code: "node packages/driftmap/dist/cli.js diff \\\n  frontend/public/developer/examples/payment-webhook-baseline.json \\\n  frontend/public/developer/examples/payment-webhook-candidate.json",
        },
      },
    ],
  },
  detection: {
    relatedSlugs: ["inference", "direction", "rules"],
    sections: [
      {
        id: "pipeline",
        heading: "Three-stage comparison pipeline",
        bullets: [
          "Parse & validate: detect JSON sample object, sample array, or OpenAPI 3.0.x or 3.1.x JSON/YAML (max 2 MiB per document).",
          "Normalize to ContractNode paths: object properties map to JSON pointers and array items fold under /* wildcards.",
          "Classify in direction: evaluate removals, additions, type shifts, nullability, requiredness, enums, and constraints for response, request, or event direction.",
        ],
      },
      {
        id: "like-for-like",
        heading: "Compare like for like",
        callout: {
          tone: "info",
          title: "Avoid mixing status codes or formats",
          body: "Compare a 200 success baseline against a 200 success candidate, and keep both sides in the same format (JSON samples vs JSON samples, or OpenAPI 3.0 vs OpenAPI 3.0).",
        },
      },
    ],
  },
  installation: {
    relatedSlugs: ["cli", "sdk/javascript", "sdk/python"],
    sections: [
      {
        id: "requirements",
        heading: "Requirements",
        bullets: [
          "Browser use (Playground and Workbench): any modern desktop or mobile browser.",
          "CLI and JS/TS SDK: Node.js 20 or newer.",
          "Python SDK: Python 3.10 or newer (plus Node.js 20+ only when calling local compare()).",
        ],
      },
      {
        id: "build-cli",
        heading: "Build the checkout CLI",
        code: {
          label: "Repository root",
          language: "sh",
          code: "npm ci --prefix packages/driftmap\nnpm run build --prefix packages/driftmap\nnode packages/driftmap/dist/cli.js --version\n# driftmap-cli 0.1.4",
        },
      },
      {
        id: "version-note",
        heading: "Package status",
        callout: {
          tone: "info",
          title: "Private local SDK candidates",
          body: "Both driftmap-sdk-local (packages/sdk) and driftmap-client-local (packages/python) remain private and unpublished in this release. Build and consume them locally from the repository.",
        },
      },
    ],
  },
  quickstart: {
    toolLink: { label: "Launch playground", href: "/docs/playground" },
    relatedSlugs: ["first-comparison", "results", "examples"],
    sections: [
      {
        id: "steps",
        heading: "Try your first diff in five minutes",
        bullets: [
          "Open /docs/playground and pick the Payment webhook preset.",
          "Notice /data/currency is reported as breaking (RULE_REQUIRED_FIELD_REMOVED) and /data/total changes from number to object (RULE_WIRE_TYPE_CHANGED).",
          "Restore \"currency\": \"USD\" in the candidate JSON and watch the removed-field finding disappear live.",
          "Switch format to Markdown or JSON to copy the report for pull request review.",
        ],
      },
      {
        id: "cli-equivalent",
        heading: "CLI equivalent",
        code: {
          language: "sh",
          code: "node packages/driftmap/dist/cli.js diff baseline.json candidate.json --format markdown --out report.md",
        },
      },
    ],
  },
  "first-comparison": {
    relatedSlugs: ["baselines", "import", "direction"],
    sections: [
      {
        id: "sample-prep",
        heading: "Pick representative samples",
        paragraphs: [
          "Use an accepted production-like response (sanitized of secrets and personal data) as your baseline, and the proposed release output as your candidate.",
          "Passing an array of multiple objects lets DriftMap distinguish always-present fields from optional ones instead of assuming a single sample represents every branch.",
        ],
      },
      {
        id: "type-check",
        heading: "Watch scalar type coercion",
        code: {
          language: "json",
          code: "{\n  \"baseline\": { \"amount\": 1299, \"active\": true },\n  \"candidate\": { \"amount\": \"1299\", \"active\": null }\n}",
        },
      },
    ],
  },
  results: {
    relatedSlugs: ["breaking", "severity", "errors/ci"],
    sections: [
      {
        id: "tiers",
        heading: "Reading the summary",
        table: {
          headers: ["Severity", "Default CLI gate", "Meaning"],
          rows: [
            ["breaking", "Fails (exit 1)", "Likely to break existing consumers or callers."],
            ["warning", "Passes unless --fail-on warning", "May affect strict parsers, null checks, or enum switches."],
            ["safe", "Passes (exit 0)", "Backward-compatible under the selected direction."],
            ["info", "Passes (exit 0)", "Structural context worth noting during review."],
          ],
        },
      },
      {
        id: "limits",
        heading: "What a clean report means",
        paragraphs: [
          "Zero findings means no structural drift was detected in the supplied evidence. DriftMap does not execute your API or infer unstated business semantics.",
        ],
      },
    ],
  },
  contracts: {
    relatedSlugs: ["inference", "openapi", "baselines"],
    sections: [
      {
        id: "two-sources",
        heading: "Inferred vs declared contracts",
        paragraphs: [
          "JSON samples produce an InferredContract with rootKinds, observed nodes, a fingerprint, and inferenceVersion: 1. OpenAPI 3.0.x or 3.1.x files produce an OpenApiContract containing extracted operations, parameters, request bodies, and response schemas.",
        ],
      },
      {
        id: "evidence-quality",
        heading: "Improve inference coverage",
        bullets: [
          "Include both settled and pending order states so conditional properties are marked optional.",
          "Include at least one non-null example and one null example when a field is genuinely nullable.",
        ],
      },
    ],
  },
  baselines: {
    relatedSlugs: ["api-reference", "security/ci", "management"],
    sections: [
      {
        id: "lifecycle",
        heading: "Promotion workflow",
        bullets: [
          "Pull requests compare the candidate contract against the selected workspace baseline (read-only).",
          "Only after checks pass on a protected push to main should CI promote the candidate as the new baseline.",
          "Each promotion creates an immutable snapshot with optional versionLabel, commitSha, and actor audit metadata.",
        ],
      },
    ],
  },
  inference: {
    relatedSlugs: ["pointers", "contracts", "import"],
    sections: [
      {
        id: "rules",
        heading: "How DriftMap aggregates samples",
        table: {
          headers: ["Observed pattern", "Resulting contract"],
          rows: [
            ["Field present in all object samples", "required: true"],
            ["Field absent in at least one sample", "required: false"],
            ["Field present with value null", "kinds includes \"null\""],
            ["Array of objects", "Elements merged under /* wildcard path"],
            ["Consistent string formats", "Detected format (iso-date, day-first-date, email, uuid, jwt, plain, or mixed)"],
          ],
        },
      },
    ],
  },
  breaking: {
    relatedSlugs: ["severity", "direction", "rules"],
    sections: [
      {
        id: "common-causes",
        heading: "Common breaking changes",
        bullets: [
          "Removing a required response property or renaming it.",
          "Changing a scalar JSON type (for example number → string or number → object).",
          "Adding a required request field or narrowing request enum values.",
          "Removing an OpenAPI endpoint path, HTTP method, or documented response status.",
        ],
      },
      {
        id: "mitigation",
        heading: "Safe migration strategy",
        paragraphs: [
          "Use expand-and-contract rollouts: add the new field alongside the old field first, migrate consumers, monitor traffic, and remove the deprecated field only in a coordinated version bump.",
        ],
      },
    ],
  },
  severity: {
    relatedSlugs: ["breaking", "results", "rulesets"],
    sections: [
      {
        id: "classification",
        heading: "Warning, safe, and info examples",
        bullets: [
          "Warning: a response field becomes nullable, a string format changes, or an OpenAPI enum shifts unexpectedly.",
          "Safe: an optional response field is added or a required request field becomes optional.",
          "Info: a required response field becomes optional (verify consumer assumptions).",
        ],
      },
      {
        id: "strict-gate",
        heading: "Fail on warnings for strict consumers",
        code: {
          language: "sh",
          code: "node packages/driftmap/dist/cli.js diff baseline.json candidate.json --fail-on warning",
        },
      },
    ],
  },
  pointers: {
    relatedSlugs: ["inference", "impact"],
    sections: [
      {
        id: "syntax",
        heading: "Reading DriftMap paths",
        table: {
          headers: ["Path", "Meaning"],
          rows: [
            ["/data/currency", "Top-level object property data containing currency."],
            ["/items/*/sku", "Property sku shared across every object inside the items array."],
            ["/orders/*/tags/*", "Nested array items inside each order's tags array."],
          ],
        },
      },
      {
        id: "root-cause",
        heading: "Inspect parents before leaves",
        paragraphs: [
          "When /data/total changes from number to object, child fields such as /data/total/amount appear as additions. Fixing or migrating the parent shape usually resolves the full group of findings.",
        ],
      },
    ],
  },
  impact: {
    relatedSlugs: ["breaking", "results"],
    sections: [
      {
        id: "review-checklist",
        heading: "Assessing real consumer impact",
        bullets: [
          "Identify which downstream clients, webhooks, or SDKs deserialize the changed pointer.",
          "Check whether consumers treat missing keys and explicit null differently.",
          "Verify whether strict enum deserializers reject newly introduced values.",
          "Reproduce the diff with --direction matching the caller role (request vs response vs event).",
        ],
      },
    ],
  },
  rules: {
    relatedSlugs: ["rulesets", "cli", "sdk/javascript"],
    sections: [
      {
        id: "catalog",
        heading: "Canonical RULE_* catalog",
        paragraphs: [
          "Every finding emits a stable rule identifier from DriftMap's shared rule catalog. The CLI, JS/TS SDK, and playground all validate overrides against this exact list.",
        ],
        table: {
          headers: ["Rule ID", "Label", "Category"],
          rows: RULE_CATALOG.map((entry) => [entry.id, entry.label, entry.category]),
        },
      },
    ],
  },
  direction: {
    relatedSlugs: ["breaking", "rules"],
    sections: [
      {
        id: "matrix",
        heading: "Direction semantics",
        table: {
          headers: ["Direction", "Use for", "New required field"],
          rows: [
            ["response", "JSON returned by server to clients", "Warning"],
            ["request", "JSON sent by clients to server", "Breaking"],
            ["event", "Async webhook or queue payloads", "Evaluated as consumer payload"],
          ],
        },
      },
      {
        id: "cli-flag",
        heading: "Selecting direction in CLI",
        code: {
          language: "sh",
          code: "node packages/driftmap/dist/cli.js diff req-v1.json req-v2.json --direction request",
        },
      },
    ],
  },
  rulesets: {
    relatedSlugs: ["rules", "cli", "sdk/javascript"],
    sections: [
      {
        id: "schema",
        heading: "Configuration file format",
        paragraphs: [
          "A ruleset JSON file accepts only the top-level \"rules\" object. Keys must be known RULE_* IDs from the canonical catalog, and values must be breaking, warning, safe, or info. Unknown keys or rule IDs fail with exit code 2.",
        ],
        code: {
          label: "rules.json",
          language: "json",
          code: "{\n  \"rules\": {\n    \"RULE_REQUIRED_FIELD_REMOVED\": \"breaking\",\n    \"RULE_FIELD_BECAME_NULLABLE\": \"warning\",\n    \"RULE_OPTIONAL_FIELD_ADDED\": \"safe\"\n  }\n}",
        },
      },
      {
        id: "usage",
        heading: "Applying overrides",
        code: {
          language: "sh",
          code: "node packages/driftmap/dist/cli.js diff baseline.json candidate.json --config rules.json",
        },
      },
    ],
  },
  workspaces: {
    toolLink: { label: "Open Workbench", href: "/workbench" },
    relatedSlugs: ["management", "security/local", "security/cloud"],
    sections: [
      {
        id: "modes",
        heading: "Choosing Local vs Cloud",
        table: {
          headers: ["Mode", "Storage", "CI integration"],
          rows: [
            ["Local", "Browser IndexedDB", "Offline CLI with local files"],
            ["Cloud", "DriftMap PostgreSQL (account-scoped)", "Hosted baseline reads, promotions, badges, and reviews"],
          ],
        },
      },
    ],
  },
  import: {
    relatedSlugs: ["openapi", "errors/input"],
    sections: [
      {
        id: "accepted-inputs",
        heading: "Accepted JSON shapes",
        bullets: [
          "A single JSON object (for example { \"id\": 1, \"status\": \"ok\" }).",
          "A non-empty array of JSON objects (multiple samples combined into one contract).",
          "Maximum input size: 2 MiB per document (UTF-8 bytes).",
        ],
      },
      {
        id: "rejected",
        heading: "Rejected inputs",
        bullets: [
          "Top-level primitives (strings, numbers, booleans, null).",
          "Empty arrays [] or arrays containing non-object items.",
          "Malformed JSON (comments, trailing commas, or truncated output).",
        ],
      },
    ],
  },
  openapi: {
    relatedSlugs: ["import", "examples", "rules"],
    sections: [
      {
        id: "supported",
        heading: "Supported OpenAPI subset",
        bullets: [
          "OpenAPI 3.0.x or 3.1.x in JSON or YAML (up to 2 MiB).",
          "Local structural #/... $ref expansion (circular references are marked without infinite recursion).",
          "HTTP operations, parameters, request bodies, response status codes, enums, nullability, requiredness, and supported validation constraints.",
        ],
      },
      {
        id: "unsupported",
        heading: "Explicitly rejected",
        callout: {
          tone: "warning",
          title: "Import boundaries",
          body: "External $ref URLs are never fetched. AsyncAPI and advanced JSON Schema keywords such as $dynamicRef are unsupported. Swagger 2.0 inline parameters and Postman v2.1 saved JSON examples can be converted. Imported scripts never run.",
        },
      },
    ],
  },
  running: {
    toolLink: { label: "Open Workbench", href: "/workbench" },
    relatedSlugs: ["results", "graph", "cli"],
    sections: [
      {
        id: "repro",
        heading: "Reproducing browser findings in CI",
        bullets: [
          "Record the exact baseline document, candidate document, and direction (response, request, or event).",
          "Run the checkout CLI with the same pair and direction flags to guarantee identical rule classification.",
          "Use severity filters in Workbench to focus reviews on breaking or warning items first.",
        ],
      },
    ],
  },
  graph: {
    toolLink: { label: "Open Workbench", href: "/workbench" },
    relatedSlugs: ["pointers", "running"],
    sections: [
      {
        id: "navigation",
        heading: "Exploring the contract graph",
        bullets: [
          "Select any node to inspect its JSON pointer, before/after types, rule ID, and explanation.",
          "Color cues reflect severity tiers: breaking, warning, safe, and info.",
          "Spatial layout optimizes readability; rely on the pointer and classification rather than edge length for risk.",
        ],
      },
    ],
  },
  exports: {
    relatedSlugs: ["sharing", "cli", "security/data"],
    sections: [
      {
        id: "formats",
        heading: "Report formats",
        table: {
          headers: ["Format", "Best for", "Data exposure note"],
          rows: [
            ["JSON", "Automation, custom scripts, archival", "Structured summary and changes; no embedded review URL"],
            ["Markdown", "PR comments and human review", "May include a compressed Workbench review link containing samples"],
            ["Text", "Terminal logs and CI output", "Supports --quiet, --verbose, and --color auto|always|never"],
          ],
        },
      },
    ],
  },
  sharing: {
    relatedSlugs: ["security/scopes", "security/revocation", "exports"],
    sections: [
      {
        id: "two-links",
        heading: "Local vs hosted review links",
        bullets: [
          "Local links contain compressed sample data. Opening the Workbench requires sign-in, but anyone with the URL can decode the data. Local links cannot be revoked on the server.",
          "Hosted review link: uses a signed review-scoped token bound to one workspace and snapshot pair. Revoke it immediately in Billing or by deleting either snapshot.",
        ],
      },
    ],
  },
  management: {
    relatedSlugs: ["workspaces", "baselines", "storage"],
    sections: [
      {
        id: "tips",
        heading: "Keeping workspaces organized",
        bullets: [
          "Use one workspace per API or event stream so baseline promotion history stays coherent.",
          "Export reports before clearing browser storage when working in Local mode.",
          "Set a clear versionLabel on promotions (for example release tags or main YYYY-MM-DD).",
        ],
      },
    ],
  },
  plans: {
    toolLink: { label: "View pricing", href: "/pricing" },
    relatedSlugs: ["usage", "storage", "subscriptions"],
    sections: [
      {
        id: "tiers",
        heading: "Account-level tiers",
        paragraphs: [
          "DriftMap offers Free, Pro, Team, and Enterprise tiers configured server-side. Every subscription covers one owner account (linked Google/GitHub providers share the same quota pool). Team provides higher resource ceilings rather than multi-seat billing.",
        ],
      },
    ],
  },
  usage: {
    relatedSlugs: ["plans", "periods", "errors/rate"],
    sections: [
      {
        id: "metered",
        heading: "What counts toward allowances",
        bullets: [
          "Metered: cloud comparisons, hosted baseline reads/promotions (CI operations), grant issuance, and cloud writes.",
          "Free / unmetered: Docs Playground, Local Workbench (IndexedDB), offline CLI runs, and GET /api/health.",
          "Observation mode logs commercial overages while keeping auth, suspension, size limits, and anti-abuse rate limits active.",
        ],
      },
    ],
  },
  storage: {
    relatedSlugs: ["usage", "plans"],
    sections: [
      {
        id: "accounting",
        heading: "Logical storage calculation",
        paragraphs: [
          "DriftMap tracks logical JSONB bytes across Workspaces, ContractSnapshots, PayloadSamples, ContractDiffs, and ContractChanges (excluding timestamp fields, indexes, and auth tables). Individual document uploads are separately capped at 2 MiB.",
        ],
      },
    ],
  },
  periods: {
    relatedSlugs: ["usage", "subscriptions"],
    sections: [
      {
        id: "windows",
        heading: "Window boundaries",
        bullets: [
          "Free accounts reset on UTC calendar month boundaries.",
          "Paid accounts align monthly usage windows to subscription start (including annual contracts).",
          "Daily comparison counters always reset at 00:00 UTC.",
          "Plan changes preserve the active period's recorded usage until the next reset boundary.",
        ],
      },
    ],
  },
  subscriptions: {
    toolLink: { label: "Open Billing", href: "/billing" },
    relatedSlugs: ["plans", "periods"],
    sections: [
      {
        id: "requests",
        heading: "Manual plan requests and cancellations",
        paragraphs: [
          "Submitting a plan selection in Billing records a pending request for operator review; it does not immediately activate a paid tier or process payment. Scheduled cancellations retain access through the end of the active term, whereas account suspension takes effect immediately.",
        ],
      },
    ],
  },
  credentials: {
    relatedSlugs: ["security/scopes", "security/revocation", "api-reference"],
    sections: [
      {
        id: "issuing",
        heading: "Issuing and storing scoped tokens",
        bullets: [
          "Open a synced cloud workspace with a baseline in Workbench and select CI export.",
          "Store DRIFTMAP_BASELINE_TOKEN (read scope) and DRIFTMAP_PROMOTE_TOKEN (promote scope) as separate CI secrets.",
          "Send tokens in the Authorization: Bearer <token> header rather than query parameters.",
          "Use badge-only tokens for README SVGs so contract data is never exposed.",
        ],
      },
    ],
  },
  notifications: {
    toolLink: { label: "Open API Monitors", href: "/monitors" },
    relatedSlugs: ["usage", "subscriptions", "integrations"],
    sections: [
      {
        id: "alerts",
        heading: "Account inbox events",
        bullets: [
          "Usage allowance thresholds at 80%, 90%, and 100% emitted transactionally for all nine metered resources (comparisons, daily, ci, apiRequests, workspaces, snapshots, bytes, tokens, and reviews) and deduplicated per billing window.",
          "Administrative quota adjustments above a threshold also emit deduplicated notifications.",
          "Subscription assignments, pending request decisions, and expiry reminders (reconciled on inbox sync). Mark individual notices or the entire inbox as read from the header bell.",
          "API monitor incidents (breaking drift, downtime, latency, unexpected HTTP status) and recovery notices.",
        ],
      },
      {
        id: "monitoring-quotas",
        heading: "Scheduled API monitoring quotas",
        paragraphs: [
          "DriftMap API monitoring uses scheduled polling driven by a 5-minute dispatcher tick, not instantaneous push checks. Expect detection latency equal to your configured monitor interval plus up to 5 minutes of scheduling lag (or trigger a manual check from /monitors).",
          "Monthly monitor checks use a dedicated monitorChecks counter and do not deduct from your ordinary apiRequests allowance. Hard per-tenant monitoring limits and global tick budgets remain active even when DRIFTMAP_QUOTAS is in observe mode.",
        ],
        table: {
          headers: ["Plan", "Active monitors", "Min interval", "Monthly checks", "Alert channels", "History retention"],
          rows: [
            ["Free", "1", "60 min", "750", "1", "14 days"],
            ["Pro", "10", "15 min", "15,000", "5", "30 days"],
            ["Team", "50", "15 min", "50,000", "20", "90 days"],
            ["Enterprise", "Custom", "15 min (custom)", "Custom", "Custom", "Custom"],
          ],
        },
      },
      {
        id: "incident-lifecycle",
        heading: "Incident lifecycle & alert delivery",
        bullets: [
          "Failure conditions (downtime, unexpected HTTP status, latency) must exceed your failureThreshold consecutive checks before opening an incident. Breaking contract drift alerts immediately on detection.",
          "Active incidents move through open → acknowledged → resolved. Cooldown windows suppress duplicate re-alerts for the same condition fingerprint; HTTP 304 responses keep open breaking-drift incidents active until the contract actually changes.",
          "Promoting a new workspace baseline automatically invalidates cached ETags, Last-Modified headers, and contract hashes so the next check re-evaluates against the new baseline.",
          "External Slack, Discord, and generic HTTPS webhook deliveries are at-least-once (retried up to 3 times on HTTP 429, 5xx, timeout, or network errors). Deduplicate receivers using Idempotency-Key or X-DriftMap-Delivery-Id.",
        ],
      },
      {
        id: "webhook-signatures",
        heading: "Verifying signed HTTPS webhooks",
        paragraphs: [
          "Generic HTTPS webhooks include X-DriftMap-Timestamp (Unix seconds), X-DriftMap-Delivery-Id, Idempotency-Key, and X-DriftMap-Signature-256 formatted as t=<ts>,v1=<hex>. Reject timestamps older than 5 minutes and compare signatures in constant time.",
        ],
        code: {
          label: "Node.js verification example",
          language: "ts",
          code: "import { createHmac, timingSafeEqual } from 'node:crypto';\n\nexport function verifyDriftMapSignature(rawBody: string, header: string, secret: string) {\n  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=')));\n  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');\n  return parts.v1?.length === expected.length && timingSafeEqual(Buffer.from(parts.v1), Buffer.from(expected));\n}",
        },
        callout: {
          tone: "warning",
          title: "Operational limitations & outbound security",
          body: "Targets and webhook destinations must use public HTTPS on port 443. Private, loopback, link-local, cloud metadata, 6to4, Teredo, and non-canonical IPv4-mapped IPv6 addresses are blocked with DNS pinning. Authorization headers are stripped on cross-origin redirects. Email alerts are not included.",
        },
      },
    ],
  },
  security: {
    relatedSlugs: ["security/scopes", "security/revocation", "security/ci"],
    sections: [
      {
        id: "auth-model",
        heading: "Two separate auth planes",
        table: {
          headers: ["Plane", "Mechanism", "Used for"],
          rows: [
            ["Browser session", "Google / GitHub OAuth + database session", "Local and cloud Workbench, Billing, account settings, admin"],
            ["Machine-to-machine", "HMAC-v1 workspace-scoped Bearer token", "GET/POST /baseline, GET /badge, GET /review"],
          ],
        },
        callout: {
          tone: "security",
          title: "Never export session cookies to CI",
          body: "CI runners and scripts must use workspace-scoped bearer tokens issued from Workbench—never browser session cookies.",
        },
      },
    ],
  },
  "security/scopes": {
    relatedSlugs: ["security/revocation", "api-reference", "credentials"],
    sections: [
      {
        id: "matrix",
        heading: "Scope permissions (90-day lifetime)",
        table: {
          headers: ["Scope", "Allowed endpoints", "Can promote?"],
          rows: [
            ["read", "GET /baseline, GET /badge", "No"],
            ["promote", "POST /baseline", "Yes"],
            ["badge", "GET /badge", "No"],
            ["review", "GET /review (snapshot-bound)", "No"],
          ],
        },
      },
    ],
  },
  "security/revocation": {
    toolLink: { label: "Manage credentials in Billing", href: "/billing#credentials" },
    relatedSlugs: ["security/scopes", "errors/auth"],
    sections: [
      {
        id: "rotate",
        heading: "Revoking and rotating a token",
        bullets: [
          "Open Billing → API credentials and revoke the affected CI bundle or review grant.",
          "Confirm the revoked token immediately returns HTTP 401.",
          "Issue a replacement from the workspace CI export panel and update only the affected CI secret.",
        ],
      },
    ],
  },
  "security/data": {
    relatedSlugs: ["security/local", "security/cloud", "exports"],
    sections: [
      {
        id: "redaction",
        heading: "Data minimization practices",
        bullets: [
          "Strip API keys, bearer tokens, emails, and customer PII from payload samples before syncing or sharing.",
          "Prefer synthetic fixtures (such as the downloadable examples) when opening bug reports.",
          "Remember that Markdown reports can include compressed Workbench review links containing sample data.",
        ],
      },
    ],
  },
  "security/local": {
    relatedSlugs: ["security/data", "workspaces"],
    sections: [
      {
        id: "offline",
        heading: "Zero-network comparison options",
        bullets: [
          "The interactive docs playground (/docs/playground) runs entirely in browser memory.",
          "Local Workbench mode persists only in browser IndexedDB.",
          "The checkout CLI compares local files without contacting DriftMap when --baseline is a local path and --webhook-url is unset.",
        ],
      },
    ],
  },
  "security/cloud": {
    relatedSlugs: ["security/data", "security/scopes"],
    sections: [
      {
        id: "stored",
        heading: "What cloud sync stores",
        paragraphs: [
          "Synced workspaces store inferred/OpenAPI contracts and, for JSON sample imports, the original sample values. GET /baseline returns stored samples alongside the contract when available. Grant read tokens only to trusted jobs and use badge-only tokens for public READMEs.",
        ],
      },
    ],
  },
  "security/ci": {
    toolLink: { label: "View CI templates", href: "/docs/integrations" },
    relatedSlugs: ["integrations", "security/scopes"],
    sections: [
      {
        id: "hardening",
        heading: "CI hardening checklist",
        bullets: [
          `Avoid the historical pin ${ACTION_PIN_REF} because it installs js-yaml 4.3.2. Use the read-only CLI template in Downloads.`,
          "Restrict DRIFTMAP_PROMOTE_TOKEN to protected branch environments (for example push to main).",
          "Keep pull_request jobs read-only with respect to baselines.",
          "Never expose repository secrets to fork pull requests running untrusted code.",
          "Only pass public HTTPS port-443 URLs to --webhook-url (private IPs and localhost are blocked).",
        ],
      },
    ],
  },
  troubleshooting: {
    relatedSlugs: ["errors/input", "errors/auth", "errors/rate", "errors/ci"],
    sections: [
      {
        id: "triage",
        heading: "Quick triage matrix",
        table: {
          headers: ["Signal", "Category", "First action"],
          rows: [
            ["CLI exit 1", "Drift threshold met", "Inspect findings or adjust ruleset/direction."],
            ["CLI exit 2", "Usage, input, or HTTP error", "Read stderr message; verify files, flags, or token."],
            ["HTTP 401", "Token error", "Verify scope, expiry, revocation, and workspace UUID."],
            ["HTTP 409", "Idempotency conflict", "Reload active baseline before retrying promotion."],
            ["HTTP 429", "Rate or quota limit", "Honor Retry-After and inspect Billing usage."],
          ],
        },
      },
    ],
  },
  "errors/input": {
    relatedSlugs: ["import", "openapi"],
    sections: [
      {
        id: "checks",
        heading: "Common input errors",
        bullets: [
          "Empty array [] or primitive top-level JSON.",
          "Malformed YAML, unsupported schema constraints or AsyncAPI headers.",
          "External $ref links (DriftMap never fetches remote schemas).",
          "Documents exceeding the 2 MiB UTF-8 byte cap.",
        ],
      },
    ],
  },
  "errors/auth": {
    relatedSlugs: ["security/scopes", "security/revocation"],
    sections: [
      {
        id: "checks",
        heading: "Resolving HTTP 401 / 403 / 404",
        bullets: [
          "Confirm the workspace UUID matches the token's bound workspace.",
          "Verify you are using a promote token for POST /baseline (read/badge/review tokens return 401).",
          "Check Billing to ensure the grant is not revoked or past its 90-day expiry.",
          "Ensure the workspace has a selected baseline snapshot (missing baseline returns 404).",
        ],
      },
    ],
  },
  "errors/rate": {
    relatedSlugs: ["usage", "api-reference"],
    sections: [
      {
        id: "backoff",
        heading: "Handling HTTP 429 responses",
        bullets: [
          "Read Retry-After, RateLimit-Reset, RateLimit-Limit, and RateLimit-Remaining response headers when provided (session routes always emit window counts; bearer 429s normalize code to \"limit\").",
          "Plan documentBytes violations return HTTP 413 (code: \"documentBytes\"), distinct from rate/quota HTTP 429 responses.",
          "Reduce parallel CI jobs hitting the same account or grant.",
          "Remember observation mode still enforces abuse protection rate ceilings.",
          "In the Python SDK, opt-in retries apply only to GET 502–504; HTTP 429 and POST writes never retry automatically.",
        ],
      },
    ],
  },
  "errors/ci": {
    relatedSlugs: ["cli", "integrations", "security/ci"],
    sections: [
      {
        id: "exit-codes",
        heading: "Understanding exit 1 vs exit 2",
        bullets: [
          "Exit 1 means DriftMap ran cleanly and found changes at or above --fail-on (breaking or warning).",
          "Exit 2 means invalid flags, missing file, bad --config rule ID, oversize payload, or hosted HTTP failure.",
          "Check permissions: pull-requests: write when sticky PR comments fail in GitHub Actions.",
        ],
      },
    ],
  },
  faq: {
    relatedSlugs: ["", "cli", "api-reference"],
    sections: [
      {
        id: "answers",
        heading: "Common questions",
        table: {
          headers: ["Question", "Answer"],
          rows: [
            ["Do I need an account?", "Sign in for the Workbench. The docs playground and offline CLI comparisons are public."],
            ["Can I compare YAML?", "Yes, for OpenAPI 3.0.x or 3.1.x documents up to 2 MiB."],
            ["Can a read token promote a baseline?", "No. Promotion requires a separate promote-scoped token."],
            ["Are SDKs published on npm or PyPI?", "Not yet. Both packages remain private local candidates in this repo."],
            ["Why did my diff return zero findings?", "Verify both inputs, direction (request/response/event), and whether samples cover optional fields."],
          ],
        },
      },
    ],
  },
  cli: {
    relatedSlugs: ["installation", "rulesets", "integrations"],
    sections: [
      {
        id: "commands",
        heading: "Commands and flags",
        code: {
          language: "sh",
          code: "# Local file or glob comparison\nnode packages/driftmap/dist/cli.js diff 'samples/v1/*.json' 'samples/v2/*.json' \\\n  --direction response --fail-on breaking --format markdown --out report.md\n\n# Hosted baseline comparison (token via env, never argv)\nDRIFTMAP_BASELINE_TOKEN=\"$TOKEN\" node packages/driftmap/dist/cli.js diff \\\n  --baseline \"https://driftmap.in/api/v1/workspaces/<uuid>/baseline\" \\\n  --candidate candidate.json\n\n# Promote passing main baseline\nDRIFTMAP_PROMOTE_TOKEN=\"$PROMOTE_TOKEN\" node packages/driftmap/dist/cli.js promote \\\n  \"https://driftmap.in/api/v1/workspaces/<uuid>/baseline\" candidate.json",
        },
        table: {
          headers: ["Flag", "Values", "Notes"],
          rows: [
            ["--direction", "response | request | event", "Defaults to workspace value or response."],
            ["--fail-on", "breaking | warning | off", "Threshold for exit code 1."],
            ["--format", "text | json | markdown", "Output representation."],
            ["--config", "<path>", "JSON { rules: { RULE_*: severity } }; rejects unknown rules."],
            ["--out", "<file>", "Write output to disk instead of stdout."],
            ["--quiet / --verbose", "boolean", "Verdict line only or include RULE_* IDs and sample counts."],
            ["--color", "auto | always | never", "Respects TTY and NO_COLOR in auto mode."],
            ["--webhook-url", "<https-url>", "Public HTTPS port 443 Slack, Discord, or JSON webhook."],
            ["--version / -v", "boolean", "Print checkout CLI version (0.1.0)."],
          ],
        },
      },
    ],
  },
  "sdk/javascript": {
    relatedSlugs: ["sdk/python", "api-reference", "rules"],
    sections: [
      {
        id: "build",
        heading: "Build & verify locally (private package)",
        code: {
          language: "sh",
          code: "npm test --prefix packages/sdk\n# Outputs dist/index.js (ESM), dist/index.cjs (CJS), dist/index.d.ts, dist/index.d.cts",
        },
      },
      {
        id: "local-compare",
        heading: "Local contract comparison",
        code: {
          language: "ts",
          code: "import { compare, filter, render, infer } from \"driftmap-sdk-local\";\n\nconst contract = infer({ id: 1, currency: \"USD\" });\nconst report = compare(\n  { id: 1, currency: \"USD\" },\n  { id: 1 },\n  { direction: \"response\", rules: { RULE_REQUIRED_FIELD_REMOVED: \"warning\" } },\n);\n\nconsole.log(contract.nodes.length, report.breaking, filter(report, \"warning\"));\nconsole.log(render(report, \"markdown\"));",
        },
      },
      {
        id: "hosted",
        heading: "Hosted baseline client",
        code: {
          language: "ts",
          code: "import { DriftError, Workspace } from \"driftmap-sdk-local\";\n\nconst ws = new Workspace(\"<workspace-uuid>\", { timeoutMs: 15000 });\ntry {\n  const baseline = await ws.read(process.env.DRIFTMAP_BASELINE_TOKEN!);\n  await ws.promote(process.env.DRIFTMAP_PROMOTE_TOKEN!, JSON.stringify({ id: 1 }), {\n    versionLabel: \"main 2026-12-19\",\n    commitSha: process.env.GITHUB_SHA,\n    actor: process.env.GITHUB_ACTOR,\n    idempotencyKey: \"deploy-2026-12-19\",\n  });\n  console.log(baseline.versionLabel);\n} catch (error) {\n  if (error instanceof DriftError) {\n    console.error(error.code, error.status, error.serverCode, error.retryAfter);\n  }\n}",
        },
      },
    ],
  },
  "sdk/python": {
    relatedSlugs: ["sdk/javascript", "api-reference", "cli"],
    sections: [
      {
        id: "install",
        heading: "Install locally (Python 3.10+, private package)",
        code: {
          language: "sh",
          code: "python -m pip install ./packages/python\npython -m unittest discover -s packages/python/tests -v",
        },
      },
      {
        id: "usage",
        heading: "Local bridge & HTTPS baseline client",
        code: {
          language: "python",
          code: "from driftmap import DriftError, Workspace, compare\n\nreport = compare(\n    '{\"id\": 1, \"currency\": \"USD\"}',\n    '{\"id\": 1}',\n    cli=\"packages/driftmap/dist/cli.js\",\n    direction=\"response\",\n    rules={\"RULE_REQUIRED_FIELD_REMOVED\": \"warning\"},\n)\nprint(report[\"summary\"])\n\nws = Workspace(\"<workspace-uuid>\", timeout=15, retries=1)\ntry:\n    baseline = ws.read(read_token)\n    ws.promote(promote_token, '{\"id\": 1}', version_label=\"main 2026-12-19\", commit_sha=\"030827cd\")\nexcept DriftError as err:\n    print(err.code, err.status, err.server_code, err.retry_after)",
        },
      },
    ],
  },
  "api-reference": {
    toolLink: { label: "Open interactive API reference", href: "/docs/api-reference" },
    relatedSlugs: ["security/scopes", "credentials", "integrations"],
    sections: [
      {
        id: "endpoints",
        heading: "Supported public & M2M endpoints",
        table: {
          headers: ["Method & path", "Auth", "Quota note"],
          rows: [
            ["GET /api/health", "Public", "No commercial quota"],
            ["GET /api/v1/workspaces/{id}/baseline", "Bearer read (deprecated ?token=)", "1 hosted CI op on success"],
            ["POST /api/v1/workspaces/{id}/baseline", "Bearer promote", "1 hosted CI op + 1 snapshot; commitSha overrides Idempotency-Key"],
            ["GET /api/v1/workspaces/{id}/badge", "Bearer badge/read or ?token=", "No CI debit; rate limited"],
            ["GET /api/v1/workspaces/{id}/review", "Bearer review (header only)", "No CI debit; rate limited"],
          ],
        },
      },
    ],
  },
  examples: {
    toolLink: { label: "Try fixtures in Playground", href: "/docs/playground" },
    relatedSlugs: ["quickstart", "openapi", "rulesets"],
    sections: [
      {
        id: "downloads",
        heading: "Downloadable sanitized fixtures",
        bullets: [
          "Payment webhook baseline: /developer/examples/payment-webhook-baseline.json",
          "Payment webhook candidate: /developer/examples/payment-webhook-candidate.json",
          "OpenAPI catalog baseline: /developer/examples/openapi-catalog-baseline.yaml",
          "OpenAPI catalog candidate: /developer/examples/openapi-catalog-candidate.yaml",
          "Rules override example: /developer/examples/rules.example.json",
        ],
      },
    ],
  },
  integrations: {
    toolLink: { label: "Open Integrations hub", href: "/docs/integrations" },
    relatedSlugs: ["security/ci", "cli", "api-reference"],
    sections: [
      {
        id: "platforms",
        heading: "Supported platforms",
        bullets: [
          "GitHub Actions with a checksum-verified CLI archive from Downloads.",
          "GitLab CI, Bitbucket Pipelines, Jenkins, Azure Pipelines, and CircleCI templates.",
          "Slack, Discord, and generic public HTTPS port-443 webhook notifications.",
          "Postman v2.1.0 collection (/developer/postman.json) covering all supported public & M2M endpoints.",
        ],
      },
    ],
  },
  ai: {
    toolLink: { href: "/workbench", label: "Open Workbench" },
    relatedSlugs: ["ai/getting-started", "ai/privacy", "ai/usage"],
    sections: [
      {
        id: "capabilities",
        heading: "Built-in analysis modes",
        table: {
          headers: ["Action", "Purpose", "Runs offline"],
          rows: [
            ["Explain", "Summarize what changed and why the engine flagged it.", "Yes"],
            ["Analyze Impact", "Outline affected readers, writers, and downstream workflows.", "Yes"],
            ["Suggest Fix", "Propose a backward-compatible transition strategy.", "Yes"],
            ["Generate Migration", "Create unverified adapter templates in 6 languages.", "Yes"],
            ["Generate Tests", "Create unverified regression templates for 6 targets.", "Yes"],
            ["Release Report", "Draft stakeholder-specific summaries with MD/JSON/TXT/PDF export.", "Yes"],
          ],
        },
      },
      {
        id: "boundaries",
        heading: "Deterministic engine remains authoritative",
        callout: {
          tone: "info",
          title: "Advisory output only",
          body: "AI output cannot override compatibility severity, alter stored diffs, modify schemas, execute generated code, or approve a deployment.",
        },
      },
    ],
  },
  "ai/getting-started": {
    toolLink: { href: "/workbench", label: "Try in Workbench" },
    relatedSlugs: ["ai", "ai/migration-assistant", "ai/test-generation"],
    sections: [
      {
        id: "workflow",
        heading: "Step-by-step workflow",
        bullets: [
          "Load or paste baseline and candidate payloads (or OpenAPI 3.0 or 3.1 specs) and select a finding row.",
          "Click Ask AI in the toolbar or press Alt+I to open the Intelligence side panel.",
          "Expand Evidence to verify each finding reference (F1–F12) and its aliased pointer.",
          "Use Local Analysis immediately at zero cost, or review an approved external model if enabled.",
          "Press Ctrl+Enter (Cmd+Enter on macOS) to run and Escape to close the panel.",
        ],
      },
    ],
  },
  "ai/providers": {
    relatedSlugs: ["ai/byok", "ai/privacy", "ai/usage"],
    sections: [
      {
        id: "supported-protocols",
        heading: "Supported provider adapters",
        table: {
          headers: ["Provider", "Endpoint type", "Customer BYOK"],
          rows: [
            ["OpenAI", "Chat Completions SSE", "Supported when approved"],
            ["Google Gemini", "streamGenerateContent SSE (thinking tokens billed)", "Supported when approved"],
            ["Anthropic", "Messages API SSE", "Supported when approved"],
            ["OpenRouter", "Chat Completions SSE (fallbacks disabled)", "Supported when approved"],
            ["Compatible", "Operator-pinned public HTTPS host with DNS pinning", "Platform key only"],
            ["Local", "Server-side 127.0.0.1:11434", "Platform key only"],
          ],
        },
      },
      {
        id: "fail-closed",
        heading: "No silent fallbacks",
        paragraphs: [
          "If a provider fails or returns an interrupted stream, DriftMap never retries a generation or reroutes your prompt to another vendor automatically. Switch explicitly and approve a new preview first.",
        ],
      },
    ],
  },
  "ai/byok": {
    relatedSlugs: ["ai/providers", "ai/privacy", "ai/usage"],
    sections: [
      {
        id: "lifecycle",
        heading: "Key lifecycle and storage",
        bullets: [
          "Keys are encrypted at rest with versioned AES-256-GCM envelopes bound to your account and provider origin.",
          "Saved secrets are never returned to the browser, logged, or exposed in administrator views.",
          "Testing validates model listing access (and /key on OpenRouter) without generating text.",
          "Disabling pauses future calls immediately; deleting removes the encrypted record.",
        ],
      },
      {
        id: "billing-distinction",
        heading: "Platform limits still apply",
        callout: {
          tone: "warning",
          title: "Not unlimited",
          body: "BYOK shifts token billing to your own provider account, but DriftMap still enforces request counts, token caps, rate limits, and enabled capabilities.",
        },
      },
    ],
  },
  "ai/privacy": {
    relatedSlugs: ["ai/byok", "ai/usage", "ai/troubleshooting"],
    sections: [
      {
        id: "sanitization",
        heading: "Data minimization by default",
        bullets: [
          "Raw payload samples, secrets, authorization headers, and cookies are never included in prompts.",
          "JSON pointers are aliased to /p1/p2 segments; up to 12 findings are summarized structurally.",
          "Questions are screened for API key prefixes, emails, URLs, IP addresses, and secret-like tokens.",
          "Every external call requires explicit preview review and consent before leaving the browser.",
        ],
      },
      {
        id: "retention",
        heading: "Retention boundaries",
        paragraphs: [
          "Open-panel conversation history lives only in browser memory and clears whenever you switch findings, clear history, or close the panel. Server-side request metadata (counts, tokens, cost estimates, consent hash) is retained for accounting and owner audit compliance.",
        ],
      },
    ],
  },
  "ai/usage": {
    relatedSlugs: ["ai/providers", "ai/byok", "ai/troubleshooting"],
    sections: [
      {
        id: "reservations",
        heading: "How reservations protect budgets",
        bullets: [
          "Every external attempt atomically reserves one request credit and its maximum estimated microdollar cost.",
          "Global daily/monthly, provider monthly, and customer monthly ceilings apply even when general quotas are in observe mode.",
          "Missing or incomplete usage metadata holds the full reservation rather than treating unknown cost as zero.",
          "Owner alerts fire at 50%, 80%, 90%, and 100% reservations; actual cost overruns auto-disable external processing.",
        ],
      },
    ],
  },
  "ai/migration-assistant": {
    relatedSlugs: ["ai/getting-started", "ai/test-generation", "ai/privacy"],
    sections: [
      {
        id: "languages",
        heading: "Generated adapter templates",
        bullets: [
          "TypeScript, JavaScript, and Python receive path-aware non-mutating adapter starters for JSON payload changes.",
          "Java, Go, and C# provide typed conversion wrapper starters.",
          "Inspect the side-by-side Before / after view, then copy or download the snippet for review in an isolated branch.",
        ],
      },
      {
        id: "safety-note",
        heading: "Human review required",
        paragraphs: [
          "Always confirm rename candidates, unit conversions, and missing-value defaults with the owning service team before deploying.",
        ],
      },
    ],
  },
  "ai/test-generation": {
    relatedSlugs: ["ai/migration-assistant", "ai/getting-started", "ai/troubleshooting"],
    sections: [
      {
        id: "targets",
        heading: "Supported test targets",
        table: {
          headers: ["Target", "Output format", "Validation status"],
          rows: [
            ["Vitest / Jest", "Type, boundary, null, and omission assertions (or SDK OpenAPI checks)", "Unverified"],
            ["Pytest", "Parametrized legacy type checks and missing-field tests", "Unverified"],
            ["HTTP", "Raw HTTP/1.1 example requests", "Unverified"],
            ["JSON", "Structural JSON Schema validation stub", "Unverified"],
            ["Compatibility", "Assertion wrapper using private local SDK", "Unverified"],
          ],
        },
      },
    ],
  },
  "ai/troubleshooting": {
    relatedSlugs: ["ai/providers", "ai/usage", "ai/privacy"],
    sections: [
      {
        id: "common-causes",
        heading: "Quick diagnostics",
        table: {
          headers: ["Symptom", "Likely cause", "Resolution"],
          rows: [
            ["External AI is disabled", "Server gate off, policy disabled, or account restriction.", "Use Local Analysis or ask an owner to verify /admin/ai."],
            ["Duplicate request (409)", "Same request ID submitted concurrently.", "Refresh remaining credits before regenerating."],
            ["Model terms changed (409)", "Pricing or output cap updated after preview opened.", "Re-open Review request to accept refreshed terms."],
            ["Unverifiable response", "Stream cited an unknown F#/p# or disallowed claim/URL.", "Check usage history before retrying or switch to Local Analysis."],
            ["Budget unavailable (429)", "Global, provider, or customer cap reached.", "Wait for UTC reset or ask an owner to adjust limits."],
          ],
        },
      },
    ],
  },
};

export const DOC_ARTICLES: readonly DocArticle[] = (articlesData as DocArticleMeta[]).map((meta) => {
  const enrichment = ENRICHMENTS[meta.slug];
  return {
    ...meta,
    href: docHref(meta.slug),
    sections: enrichment?.sections ?? [
      {
        id: "overview",
        heading: meta.title,
        paragraphs: [meta.lead, meta.detail],
      },
    ],
    relatedSlugs: enrichment?.relatedSlugs ?? (meta.group==="Intelligence"?["ai/getting-started","ai/privacy","ai/usage"].filter(s=>s!==meta.slug):[""]),
    ...(enrichment?.toolLink ? { toolLink: enrichment.toolLink } : {}),
  };
});

export function findDocArticle(slug: string): DocArticle | undefined {
  return DOC_ARTICLES.find((article) => article.slug === slug);
}

export function getAdjacentDocs(slug: string): { prev: DocArticle | null; next: DocArticle | null } {
  const index = DOC_ARTICLES.findIndex((article) => article.slug === slug);
  if (index === -1) return { prev: null, next: null };
  return {
    prev: index > 0 ? DOC_ARTICLES[index - 1] : null,
    next: index < DOC_ARTICLES.length - 1 ? DOC_ARTICLES[index + 1] : null,
  };
}

export function getDocsByGroup(): { group: string; articles: DocArticle[] }[] {
  return DOC_GROUPS.map((group) => ({
    group,
    articles: DOC_ARTICLES.filter((article) => article.group === group),
  })).filter((entry) => entry.articles.length > 0);
}
