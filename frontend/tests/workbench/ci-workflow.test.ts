import { describe, expect, it } from "vitest";
import { validateHostedBaselineUrl } from "@/bin/driftmap";
import {
  buildDriftMapWorkflowYaml,
  DEFAULT_DRIFTMAP_ACTION_REF,
  DRIFTMAP_SECRET_EXPRESSION,
  resolveCIWorkspaceId,
  WORKSPACE_ID_PLACEHOLDER,
} from "@/lib/workbench/ci-workflow";

describe("buildDriftMapWorkflowYaml", () => {
  it("pre-fills cloud workspaceId when signed into a cloud workspace and matches hosted CLI URL validation", () => {
    const workspaceId = "123e4567-e89b-42d3-a456-426614174000";
    const yaml = buildDriftMapWorkflowYaml({
      workspaceId,
      isCloudSignedIn: true,
      direction: "response",
      failOn: "breaking",
      candidatePath: "openapi.yaml",
      mode: "action",
    });

    const expectedBaselineUrl = `https://driftmap.in/api/v1/workspaces/${workspaceId}/baseline`;
    expect(validateHostedBaselineUrl(expectedBaselineUrl)).not.toBeNull();
    expect(yaml).toContain("pull_request:");
    expect(yaml).toContain(`uses: ${DEFAULT_DRIFTMAP_ACTION_REF}`);
    expect(yaml).toContain(`baseline-path: ${expectedBaselineUrl}`);
    expect(yaml).toContain(`baseline-token: ${DRIFTMAP_SECRET_EXPRESSION}`);
    expect(yaml).toContain("candidate-path: openapi.yaml");
    expect(yaml).toContain("fail-on: breaking");
    expect(yaml).toContain("pull-requests: write");
  });

  it("uses placeholder workspace ID and secret token when signed out or using local/review workspaces", () => {
    const localYaml = buildDriftMapWorkflowYaml({
      workspaceId: "local-1234",
      isCloudSignedIn: false,
    });
    expect(localYaml).toContain(`baseline-path: https://driftmap.in/api/v1/workspaces/${WORKSPACE_ID_PLACEHOLDER}/baseline`);
    expect(localYaml).toContain(`baseline-token: ${DRIFTMAP_SECRET_EXPRESSION}`);
    expect(localYaml).not.toContain("local-1234");

    expect(resolveCIWorkspaceId(true, "review-123e4567-e89b-42d3-a456-426614174000")).toBe(WORKSPACE_ID_PLACEHOLDER);
    expect(resolveCIWorkspaceId(true, "bad id with spaces")).toBe(WORKSPACE_ID_PLACEHOLDER);
  });

  it("renders valid driftmap-cli flags in CLI workflow mode and warning threshold when selected", () => {
    const yaml = buildDriftMapWorkflowYaml({
      workspaceId: "123e4567-e89b-42d3-a456-426614174000",
      isCloudSignedIn: true,
      direction: "request",
      failOn: "warning",
      candidatePath: "samples/*.json",
      mode: "cli",
    });

    expect(yaml).toContain("pull_request:");
    expect(yaml).toContain(`DRIFTMAP_BASELINE_TOKEN: ${DRIFTMAP_SECRET_EXPRESSION}`);
    expect(yaml).toContain("npx --yes driftmap-cli diff");
    expect(yaml).toContain("--baseline https://driftmap.in/api/v1/workspaces/123e4567-e89b-42d3-a456-426614174000/baseline");
    expect(yaml).toContain("--candidate samples/*.json");
    expect(yaml).toContain("--direction request");
    expect(yaml).toContain("--fail-on warning");
    expect(yaml).toContain("--format markdown");
  });
});
