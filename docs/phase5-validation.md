# Phase 5.11 engineering review

Base [draft #29](https://github.com/nwjud54833/drift-map/pull/29) at 98f4085. The review started from 4e5efa1, eleven commits and 69 paths. The inventory includes generated license and environment-name indexes, package metadata and tests. Commit-level checks found no matching credential patterns or accidental environment files. No production credentials were used. See [buyer instructions](phase5-handoff.md) and [feature guide](../PHASE5.md).

## Architecture and trust boundaries

```mermaid
flowchart LR
  JSON[Samples or supported REST documents] --> Engine[Shared contract engine]
  Engine --> Local[IndexedDB Workbench]
  Engine --> CLI[CLI and composite Action]
  Engine --> SDK[JS SDK and offline VS Code]
  Local --> Workers[Studio and timeline workers]
  G[GraphQL SDL or introspection] --> GraphQL[Isolated GraphQL worker]
  GraphQL --> Views[Review, dependency diagram, reports]
  Workers --> Views
  SDK -->|Opt-in compressed fragment| Local
  Local -->|Explicit cloud mode| Server[Next.js and Auth.js]
  Server --> Policy[Membership, entitlement and ownership checks]
  Policy --> PG[(PrismaPg and private Supabase tables)]
  Guest[Report reader] -->|Expiring bearer grant| Report[Redacted report endpoint]
  Report --> Policy
```

```mermaid
sequenceDiagram
  participant Owner
  participant API
  participant DB
  participant Member
  Owner->>API: Invite account ID with role
  API->>DB: Check authority and store token digest
  API-->>Owner: One-time link
  Owner-->>Member: Share over a trusted channel
  Member->>API: Authenticate and accept
  API->>DB: Lock workspace, verify issuer, account and expiry
  DB-->>API: Membership and audit event in one transaction
  Member->>API: Read projected changes or submit review
  API->>DB: Recheck role and snapshot pair
  Owner->>API: Remove reviewer
  API->>DB: Revoke membership and related invitations
```

## Requirements and boundaries

| Area | Evidence and remaining scope |
|---|---|
| Comparison | Original severities retained for ambiguous moves. Added own-property detection, required pointer escaping, set comparison and scope relaxation checks. Similarity scores are heuristic, with a bounded candidate search. |
| History | Chronological UTC comparisons, notes, filters and JSON download. Chrome restored a real local sample snapshot and verified the persisted baseline ID after reload. No cross-device restore claim. |
| Impact | Declared dependencies, transitive cycles and segment matching tested. Pointer and keyboard focus and PNG/SVG export checked. Bounded pages and focus views, no service discovery. |
| Playground | Deterministic local JSON and client snippets. Corrected fractional integer bounds, nullable enum checks, undeclared required fields, Unicode lengths and selection of wildcard/default statuses. No live HTTP executor. |
| Reports | Checked owner issuance, cross-account denial, expiry, revocation, sample redaction and changing the fragment in the same tab. Paths remain visible. PDF uses the browser print dialog. |
| REST formats | OpenAPI 3.0/3.1 JSON and YAML with local references and bounded schema support. Inline Swagger 2 and Postman 2.1 JSON examples are conversions. No external references, script execution or full JSON Schema conformance. Security compares declared requirements, not identity provider configuration. |
| Teams | Real PostgreSQL and synthetic database sessions. Reviewed server roles, single-use invitation races, expiry, stale approval, removal and recipient-confirmed ownership transfer. Raw workspace data stays owner-only. No simultaneous editing or seat billing. |
| VS Code | Real host activated the installed package, registered six commands and compared local files and a saved baseline. Verified diagnostic location and clearing after edit. Tested the generated Workbench fragment separately in Chrome. No Marketplace publication or end-to-end OS browser prompt automation. |
| GraphQL | SDL and introspection, subscription and mutation roots, input defaults, wrappers, enum, union and interface changes. No resolver execution or custom directive interpretation. |
| Product | Six Studio views at 360, 390, 768, 1024, 1440 and 1920 in Chrome. Checked other routes for width overflow. Maintains the listing flag. Manual assistive technology and physical devices remain untested. |

## Isolation and monitoring

Local PostgreSQL 17.12 rehearsals used two new loopback clusters with synthetic accounts and the Supabase role fixture. Clean deployment applied 13 migrations. Upgrade from the 11 migrations in main at 3ab06af added the PR #29 Intelligence migration followed by 20261221000000_workspace_reviews. A synthetic legacy user and linked workspace survived. All 41 application schema tables including the migration ledger had RLS. Both clusters passed all 107 integration cases including grant denials. This tests source schema compatibility, not the remote ledger, an old deployed binary or live customer data.

The original monitoring runner recorded only HTTP status and ignored the errors array on exit. The original endpoint cannot be recovered from that line. Tests now fail on unexpected HTTP errors and report sanitized paths. An isolated Playwright injection returning 503 on /api/health made the monitor test exit 1. This verifies the detector, not the cause of the original response. Ten sequential runs passed in 2.94–4.03 seconds each. Three more runs included eight concurrent authenticated dashboard reads each. All 24 returned 200 in bursts lasting 162, 129 and 154 ms. After the bursts the server showed three connections for the test database, a limit of 100 and no lock waiters at that instant. The CI server must pass a final health request. Pool exhaustion and a readiness race were not observed. Keep the original isolated 503 unclassified.

The nine-test scheduler suite uses real PostgreSQL and simulated network I/O. One repetition spanned an interruption and timed out after roughly 904 seconds wall time in the 65-second deadline test. Do not treat that as an HTTP 503 or discard it. Ten complete monitoring suite passes across eleven attempts (including three integration runs) retained the original deadline. The separate delivery claim fix in 7623705 covers nested-loop plans, with no evidence linking it to that browser response.

## Performance and accessibility

Local Windows, Chrome and Node 24. One warmup and eleven timed SDK comparisons per synthetic field count with ten percent type changes. The first column uses the earlier Phase 5 local engine bundle and the second uses the reviewed SDK with optional insights. Browser measurements used the Studio worker on pre-inferred snapshots, one switch per size. Heap is a CDP main-target reading after opening Studio. It excludes a peak RSS measurement. Timer gap is the longest observed spacing on an 8 ms main-thread timer during the switch.

| Fields | Earlier median ms | Reviewed median ms | UI ms | Timer gap ms | Heap MiB |
|---:|---:|---:|---:|---:|---:|
|100|1.37|1.53|35|11|20.55|
|500|6.16|4.96|28|10|20.16|
|1,000|9.00|9.31|27|9|29.79|
|5,000|41.47|42.26|71|19|43.60|
|10,000|90.81|93.74|113|25|82.60|

Rapid input changes terminated obsolete workers at all sizes. Only one final result arrived per quick pair of selections. Up to 24 finding rows mounted. This is a local sample and does not predict cold loads, mobile CPU or adversarial schemas. First-load Workbench JS was 247 kB versus 240 kB on PR #29. Home stayed 118 kB.

Chrome accessibility tree checks found no unnamed buttons, text, search, checkbox, meter, spin or combo controls in the sampled states. Keyboard entry, tab navigation, graph selection, Escape and focus restoration to Inputs passed. Sampled enabled HTML text contrast was at least 5.67 to 1 against resolved backgrounds. This excluded SVG, disabled controls and placeholders. Reduced-motion button transition duration was zero. This is not a full WCAG certification.

## Decision

Draft review only. Keep production unchanged until the entire stack is reviewed, hosted checks are green, recovery and hosted ACL gates are verified and live OAuth has been tested with designated accounts. Keep external AI and real payments disabled. No additional services were purchased. Pre-launch with $0 verified revenue.
