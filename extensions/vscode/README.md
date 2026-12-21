# DriftMap for VS Code

Install the VSIX with Extensions → Install from VSIX. Run DriftMap: Compare contract files, choosing the old response first. Use Explorer → DriftMap or Problems to jump to findings. Removed fields appear on the baseline. Source positions are hints using the first matching key or the document start for synthetic pointers. The first 1,000 diagnostics are displayed. Editing invalidates the results.

Use Save active file as baseline to remember a file URI for this workspace. Compare active file with baseline reads current contents. Copy migration recommendations, Show comparison history and Open comparison in Workbench are palette commands. Only counts and timestamps persist in the last 30 entries. Local file scheme only. Analysis runs offline in the extension host. Opening a review requires confirmation and a compatible Workbench with fragment support. Links include recoverable source data, including in browser history.

Build with npm ci in frontend and packages/driftmap, then npm test here. Package with vsce package --no-dependencies --allow-missing-repository. Requires VS Code 1.90 or later.

## Installed extension smoke test

Install the VSIX into an empty profile with a separate extensions directory. Launch the VS Code executable with a fresh user data directory, --extensionDevelopmentPath pointing to the unpacked installed driftmap.driftmap directory and --extensionTestsPath pointing to the absolute host-test.cjs path from this checkout. Use a disposable workspace. The runner creates two synthetic files under the system temporary directory, checks command registration, compares local files and a saved baseline, and verifies diagnostic invalidation on edit. An optional DRIFTMAP_HOST_LOG path records the results. The runner is excluded from the package.
