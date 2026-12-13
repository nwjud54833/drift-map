import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { WorkbenchToolbar } from "@/components/driftmap/workbench-toolbar";
import { WorkbenchInspector } from "@/components/driftmap/workbench-inspector";
import { CISetupModal } from "@/components/driftmap/ci-setup-modal";
import { toFinding } from "@/lib/driftmap/presentation";

const SAMPLE_FINDING = toFinding(
  {
    id: "/customer/email:field-removed",
    pointer: "/customer/email",
    kind: "field-removed",
    severity: "breaking",
    title: "Field removed",
    explanation: "The email field was removed from responses.",
    before: {
      pointer: "/customer/email",
      label: "email",
      kinds: ["string"],
      presentInSamples: 3,
      totalSamples: 3,
      required: true,
      examples: ["a@b.co"],
    },
    after: null,
  },
  { direction: "response", candidateVersion: "v2" },
);

describe("Workbench sellable UI features", () => {
  it("shows Copy PR Summary only when diff results exist and highlights Block in CI for breaking drift", () => {
    const emptyToolbar = renderToStaticMarkup(
      <WorkbenchToolbar
        workspaces={[]}
        active={null}
        mode="local"
        onChangeMode={() => undefined}
        onSelectWorkspace={() => undefined}
        onOpenDrawer={() => undefined}
        onFormatJSON={() => undefined}
        onInferAndCompare={() => undefined}
        streaming={false}
        onToggleStreaming={() => undefined}
        payloadBytes={0}
        onCopyMarkdown={() => undefined}
        hasDiffResults={false}
        breakingCount={0}
        onExportCI={() => undefined}
        onExportJSON={() => undefined}
        onShareReview={() => undefined}
        sharingReview={false}
        pending={false}
        onLoadExampleDiff={() => undefined}
        cloudStatus={null}
        onSignIn={() => undefined}
      />,
    );
    expect(emptyToolbar).not.toContain("Copy PR Summary");
    expect(emptyToolbar).toContain("Block in CI");
    expect(emptyToolbar).toContain('aria-label="Block this in GitHub CI"');

    const activeToolbar = renderToStaticMarkup(
      <WorkbenchToolbar
        workspaces={[]}
        active={null}
        mode="local"
        onChangeMode={() => undefined}
        onSelectWorkspace={() => undefined}
        onOpenDrawer={() => undefined}
        onFormatJSON={() => undefined}
        onInferAndCompare={() => undefined}
        streaming={false}
        onToggleStreaming={() => undefined}
        payloadBytes={128}
        onCopyMarkdown={() => undefined}
        hasDiffResults={true}
        breakingCount={2}
        onCopyPrSummary={() => true}
        onOpenCISetup={() => undefined}
        onExportCI={() => undefined}
        onExportJSON={() => undefined}
        onShareReview={() => undefined}
        sharingReview={false}
        pending={false}
        onLoadExampleDiff={() => undefined}
        cloudStatus={null}
        onSignIn={() => undefined}
      />,
    );
    expect(activeToolbar).toContain("Copy PR Summary");
    expect(activeToolbar).toContain('aria-label="Block 2 breaking changes in GitHub CI"');
  });

  it("renders the Block This in GitHub CI modal with cloud pre-fill or guest placeholders", () => {
    const signedOutHtml = renderToStaticMarkup(
      <CISetupModal
        workspaceId="local-ws"
        workspaceName="Local Workspace"
        isCloudSignedIn={false}
        hasBaseline={true}
        direction="response"
        breakingCount={1}
        onClose={() => undefined}
      />,
    );
    expect(signedOutHtml).toContain("Block breaking API drift in GitHub CI");
    expect(signedOutHtml).toContain("1 breaking change detected");
    expect(signedOutHtml).toContain(".github/workflows/driftmap.yml");
    expect(signedOutHtml).toContain("YOUR_WORKSPACE_ID");
    expect(signedOutHtml).toContain("secrets.DRIFTMAP_TOKEN");
    expect(signedOutHtml).toContain("Copy workflow YAML");
    expect(signedOutHtml).not.toContain("local-ws");

    const cloudHtml = renderToStaticMarkup(
      <CISetupModal
        workspaceId="123e4567-e89b-42d3-a456-426614174000"
        workspaceName="Orders Cloud API"
        isCloudSignedIn={true}
        hasBaseline={true}
        direction="response"
        breakingCount={0}
        onClose={() => undefined}
        onOpenTokenExport={() => undefined}
      />,
    );
    expect(cloudHtml).toContain("Workspace ID pre-filled");
    expect(cloudHtml).toContain("123e4567-e89b-42d3-a456-426614174000");
    expect(cloudHtml).toContain("Issue workspace tokens");
  });

  it("warns before copying when a signed-in workspace has no baseline", () => {
    const html = renderToStaticMarkup(
      <CISetupModal workspaceId="workspace1" isCloudSignedIn hasBaseline={false}
        direction="event" breakingCount={0} onClose={() => undefined} />,
    );
    expect(html).toContain("Save a baseline in this cloud workspace.");
    expect(html).toContain('aria-describedby="ci-checklist"');
    expect(html).toContain("Copy workflow YAML template");
    expect(html.indexOf("Setup required")).toBeLessThan(html.indexOf("Copy workflow"));
  });

  it("renders Copy link to this change button and permalink highlight state in WorkbenchInspector", () => {
    const html = renderToStaticMarkup(
      <WorkbenchInspector
        finding={SAMPLE_FINDING}
        candidateVersion="v2"
        index={0}
        total={1}
        onCopyReport={() => undefined}
        onCopyPath={() => undefined}
        onCopyPermalink={() => true}
        isPermalinkFocused={true}
      />,
    );
    expect(html).toContain('aria-label="Copy link to this change"');
    expect(html).toContain('data-permalink-focused="true"');
    expect(html).toContain("Linked path");
  });
});
