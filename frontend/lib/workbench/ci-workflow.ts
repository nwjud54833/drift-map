import type { ContractDirection } from "@/lib/contract/types";

export type CIWorkflowMode = "action" | "cli";
export type CIFailOn = "breaking" | "warning";

export const DEFAULT_DRIFTMAP_ACTION_REF = "nwjud54833/drift-map@v2.5.12";
export const WORKSPACE_ID_PLACEHOLDER = "YOUR_WORKSPACE_ID";
export const DRIFTMAP_SECRET_EXPRESSION = "${{ secrets.DRIFTMAP_TOKEN }}";

export interface CIWorkflowOptions {
  workspaceId?: string | null;
  isCloudSignedIn?: boolean;
  direction?: ContractDirection;
  failOn?: CIFailOn;
  candidatePath?: string;
  mode?: CIWorkflowMode;
}

/**
 * Resolves the workspace identifier for hosted CI baseline URLs, pre-filling
 * only genuine signed-in cloud workspace IDs and falling back to a placeholder.
 */
export function resolveCIWorkspaceId(
  isCloudSignedIn: boolean | undefined,
  workspaceId: string | null | undefined,
): string {
  if (!isCloudSignedIn || !workspaceId) return WORKSPACE_ID_PLACEHOLDER;
  if (workspaceId.startsWith("review-")) return WORKSPACE_ID_PLACEHOLDER;
  return /^[A-Za-z0-9_-]{1,64}$/.test(workspaceId) ? workspaceId : WORKSPACE_ID_PLACEHOLDER;
}

function safeCandidatePath(candidatePath: string | undefined): string {
  const trimmed = candidatePath?.trim();
  if (!trimmed || !/^[A-Za-z0-9_./*-]{1,120}$/.test(trimmed)) {
    return "samples/candidate.json";
  }
  return trimmed;
}

/**
 * Builds a ready-to-commit `.github/workflows/driftmap.yml` snippet using
 * DriftMap's pinned composite GitHub Action or standalone `driftmap-cli`.
 */
export function buildDriftMapWorkflowYaml(options: CIWorkflowOptions = {}): string {
  const resolvedWorkspaceId = resolveCIWorkspaceId(options.isCloudSignedIn, options.workspaceId);
  const direction: ContractDirection = options.direction ?? "response";
  const failOn: CIFailOn = options.failOn === "warning" ? "warning" : "breaking";
  const candidatePath = safeCandidatePath(options.candidatePath);
  const mode: CIWorkflowMode = options.mode === "cli" ? "cli" : "action";
  const baselineUrl = `https://driftmap.in/api/v1/workspaces/${resolvedWorkspaceId}/baseline`;

  if (mode === "cli") {
    return `name: DriftMap contract gate

on:
  pull_request:

permissions:
  contents: read

jobs:
  contract-diff:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
      - name: Fail PR on breaking API drift
        env:
          DRIFTMAP_BASELINE_TOKEN: ${DRIFTMAP_SECRET_EXPRESSION}
        run: |
          npx --yes driftmap-cli diff \\
            --baseline ${baselineUrl} \\
            --candidate ${candidatePath} \\
            --direction ${direction} \\
            --fail-on ${failOn} \\
            --format markdown
`;
  }

  return `name: DriftMap contract gate

on:
  pull_request:

permissions:
  contents: read
  pull-requests: write

jobs:
  contract-diff:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: ${DEFAULT_DRIFTMAP_ACTION_REF}
        with:
          baseline-path: ${baselineUrl}
          baseline-token: ${DRIFTMAP_SECRET_EXPRESSION}
          candidate-path: ${candidatePath}
          fail-on: ${failOn}
          github-token: \${{ secrets.GITHUB_TOKEN }}
`;
}
