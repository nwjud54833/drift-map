import Image from "next/image";
import { pageMetadata } from "@/lib/seo/metadata";
import manifest from "@/lib/downloads/manifest.json";
import { ProductHeader } from "../products";
import { CopyLine, InstallGuide, DiagnosticPreview } from "../interactive";

export const metadata = pageMetadata({
  title: "DriftMap for Visual Studio Code | Download VSIX",
  description:
    "Install the DriftMap VSIX, compare local API contracts, save baselines and inspect inline diagnostics without leaving your editor.",
  canonical: "/downloads/vscode",
});

export default function Editor() {
  return (
    <>
      <ProductHeader tool="vscode">
        Spot breaking changes as you review contracts. Jump from the DriftMap
        view to a field in either file, even when you’re offline.
      </ProductHeader>
      <section className="dl-split" id="install">
        <div>
          <h2>Install the extension</h2>
          <InstallGuide tool="vscode" />
          <ol>
            <li>
              Download and verify the VSIX. Open the Extensions view in VS Code.
            </li>
            <li>
              Choose <strong>… → Install from VSIX…</strong> and select{" "}
              <code>{manifest.vscode.name}</code>.
            </li>
            <li>
              Reload the window if prompted. Open the Command Palette with{" "}
              <kbd>Ctrl Shift P</kbd> or <kbd>⌘ Shift P</kbd> on Mac.
            </li>
          </ol>
          <p>
            Or run this in the download folder with the VS Code command line
            installed.
          </p>
          <CopyLine
            value={"code --install-extension " + manifest.vscode.name}
            label="VSIX install"
          />
        </div>
        <figure>
          <Image
            unoptimized
            src="/downloads/commands.png"
            width={1520}
            height={960}
            alt="DriftMap comparison, account and workspace commands in the VS Code Command Palette"
          />
          <figcaption>Search for DriftMap in the Command Palette.</figcaption>
        </figure>
      </section>
      <section className="dl-split">
        <div>
          <h2>Inspect a removed field</h2>
          <DiagnosticPreview />
          <p>
            Run <strong>DriftMap: Compare API Contracts</strong>. Select the
            old JSON file first, then the new one. When currency is missing, the
            extension underlines its original key in the baseline.
          </p>
          <h3>Compare against a saved baseline</h3>
          <p>
            Open the baseline file and choose{" "}
            <strong>Save active file as baseline</strong>. Switch to the
            candidate and run <strong>Compare active file with baseline</strong>
            . This stores a file reference, so the next comparison reads its
            current contents.
          </p>
        </div>
        <figure>
          <Image
            unoptimized
            src="/downloads/problems.png"
            width={1520}
            height={960}
            alt="Two order responses with a missing currency, a changed total and a null tracking ID in Problems"
          />
          <figcaption>
            The Problems panel points to the original field.
          </figcaption>
        </figure>
      </section>
      <section>
        <h2>Command reference</h2>
        <p>
          Type <code>DriftMap:</code> in the palette. No extension-specific
          shortcuts are assigned by default.
        </p>
        <ul className="dl-commands">
          {manifest.vscode.commands.map((command) => (
            <li key={command}>{command}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Extension support</h2>
        <details id="release" open>
          <summary>Release notes · v{manifest.vscode.version}</summary>
          <p>
            Updates the command guide and extension branding. Includes VS Code <code>AuthenticationProvider</code> sign-in
            with PKCE S256 and <code>SecretStorage</code>, Account sidebar,
            status bar states, Workspace Trust gating, and workspace switching,
            alongside local file comparisons, inline diagnostics, findings tree,
            saved baselines, migration recommendations, comparison history, and
            optional read-only Workbench handoff.
          </p>
        </details>
        <details>
          <summary>Missing diagnostics or commands</summary>
          <p>
            Confirm the extension is enabled in this profile and both files are
            local. Re-run the comparison after edits. Locations are best-effort
            for repeated keys and generated paths. The view shows up to 1,000
            findings.
          </p>
        </details>
        <details>
          <summary>Privacy and offline use</summary>
          <p>
            Comparison runs in the local extension host. History retains counts
            and timestamps for up to 30 comparisons. Opening Workbench requires
            sign-in and confirmation and includes both documents in a recoverable URL
            fragment. Browser history can retain the link. Never use this
            handoff with secrets.
          </p>
        </details>
        <details>
          <summary>Update or uninstall</summary>
          <p>
            To update, verify a newer VSIX and repeat the installation. To
            remove DriftMap, open Extensions, select DriftMap in the active
            profile, choose Uninstall and reload if requested.
          </p>
        </details>
      </section>
    </>
  );
}
