# Phase 5 local verification

Review base is draft PR #29 at 98f408573922023df860b54f453392217496e74b. All checks below concern a local worktree, synthetic contracts and a dedicated local test database. No production verification is implied. Full checks were grouped across phases and repeated on the integrated candidate. There is no independent six-width or build certification for each intermediate commit.

## Automated gates

| Suite | Passing | Exit |
|---|---:|---:|
| frontend npm test (64 files) | 574 | 0 |
| PostgreSQL 17.12, RUN_DB_TESTS and ACL rehearsal (5 files) | 107 | 0 |
| packages/driftmap npm test | 23 | 0 |
| packages/sdk npm test | 7 | 0 |
| packages/python unittest discover | 5 | 0 |
| extensions/vscode npm test | 3 | 0 |

Total 719 test cases. Frontend npm run lint, npm run typecheck, npm run build, Prisma validate and migrate status exited 0. The CLI, SDK and extension tests also built their bundles. The VS Code typings check passed with 1.90 declarations. An isolated VS Code CLI profile installed driftmap.driftmap@0.1.0 and listed the package. The interactive extension host, command palette and Marketplace were not tested.

The one additive review migration brought the disposable database to 13 migrations. Verified RLS on the three new tables and ACL tests for anon, authenticated, service_role and dm_public_probe. Tested single-use acceptance races, expiration, stale pairs, role checks, owner transfer, removed membership and report revocation. The first combined test was split to verify ownership transfer independently within account admission limits. A separate pre-existing intermittent failure in alert delivery led to materializing the one-row selection before claiming it. A nested-loop regression and the original recovery and 32-monitor tests passed on repeated runs. The scheduler uses real time and PostgreSQL with simulated remote responses.

## Browser evidence

Chrome used local production builds, no CSP bypass, localhost and two distinct synthetic Auth.js database sessions. API isolation and member actions used same-origin requests from browser pages. Verified creation of a cloud workspace and two snapshots, review approval and comment reload, rejection before invitation and after removal, editor denial on raw workspace data, non-admin denial, redacted anonymous report and billing revocation. Authorization was tested through sessions, without real Google or GitHub login.

At 360, 390, 768, 1024, 1440 and 1920 CSS pixels, the six Studio panes had no horizontal dialog overflow. Checked sample loading, split/tree/unified modes, navigation, graph pan, fit, focus, keyboard selection, offline simulation, JSON export and SDL comparison. Checked SVG and PNG downloads at 1440. The Workbench opened a compressed VS Code fragment in read-only mode after same-page navigation. Billing, account settings, owner commerce, docs, pricing, sign-in and home returned HTTP 200 with no page-width overflow in the six-width loop. These are browser viewport checks, not physical phone, screen reader or all-browser tests.

The existing intelligence and monitoring E2E scripts ran against the disposable DB with local Chrome and temporary module-path adaptations. Intelligence verified admin denial, the local gate and disabled external models. The monitoring UI test logged an unidentified 503 and console error on its first run despite exit 0. A rerun with path logging passed without either error. Reproduce under CI before rollout. No real monitoring target, schedule or external AI was activated in production.

## Performance

Next.js 15.5.29 first-load JS from two local optimized builds on the same host, in kB as reported by Next.

| Route | PR #29 | Phase 5 |
|---|---:|---:|
| / | 118 | 118 |
| /docs | 107 | 107 |
| /pricing | 137 | 140 |
| /billing | 140 | 143 |
| /workbench | 240 | 246 |
| /team | — | 106 |
| /report | — | 105 |

The local script took 1.28–1.31 s from opening Inputs to observing Studio rows, including browser automation and waits. This is not a production latency measurement. One synthetic Node comparison run used 500 scalar fields, ten renamed keys, warmup and 40 measured iterations. All outputs retained ten breaking and ten warning findings. Base median/p95 were 3.78/5.76 ms. Phase 5 defaults were 3.13/6.08 ms and optional insights were 3.58/5.52 ms. This small sample does not establish a speedup or large-contract performance.

## Release decision

Ready for local review. Hold production until PR #29 dependency order, protected remote checks, Vercel preview authorization, hosted role compatibility, backup/rollback, OAuth smoke, real extension-host interaction and the intermittent 503 have been resolved. Additional coverage still needed for very large contracts, every unsupported schema edge, browser printing, assistive technology, historical restore across multiple devices, and manual invitation exchange. No claim of full JSON Schema coverage, automatic consumer discovery or shared live document editing.
