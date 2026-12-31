import Image from "next/image";
import { Catalog } from "./catalog";
import manifest from "@/lib/downloads/manifest.json";
import Link from "next/link";
import { pageMetadata } from "@/lib/seo/metadata";
import { install, registry } from "@/lib/downloads/commands";
import { CopyLine, TerminalDemo } from "./interactive";
import { DownloadButton, Guide, Icon, PackageInfo } from "./products";

export const metadata = pageMetadata({
  title: "Developer Downloads | DriftMap",
  description:
    "Download the DriftMap extension for Visual Studio Code and the Node.js CLI. Compare API contracts locally or in GitHub Actions.",
  canonical: "/downloads",
});
export default function Downloads() {
  return (
    <>
      <header className="dl-intro">
        <div className="dl-label">Developer downloads · Release candidates</div>
        <h1>DriftMap, wherever you build.</h1>
        <p>
          Detect breaking API changes directly from your editor, terminal and
          development workflow.
        </p>
      </header>
      <div className="dl-cards">
        <article>
          <div className="dl-title">
            <Icon tool="vscode" />
            <div>
              <h2>
                <Link href="/downloads/vscode">VS Code Extension</Link>
              </h2>
              <PackageInfo tool="vscode" />
            </div>
          </div>
          <p>
            Compare local contracts offline, save a baseline and inspect the
            findings with inline diagnostics.
          </p>
          <Link
            className="dl-shot"
            href="/downloads/vscode"
            aria-label="Explore DriftMap for Visual Studio Code"
          >
            <Image
              src="/downloads/problems.png"
              width={1520}
              height={960}
              unoptimized
              alt="Order API comparison with three breaking changes in the VS Code Problems panel"
            />
          </Link>
          <div className="dl-actions">
            <DownloadButton tool="vscode" />
            <Guide href="/downloads/vscode#install">Installation guide</Guide>
          </div>
          <Link className="dl-sub" href="/downloads/vscode#release">
            Release notes
          </Link>
        </article>
        <article>
          <div className="dl-title">
            <Icon tool="cli" />
            <div>
              <h2>
                <Link href="/downloads/cli">Command Line Interface</Link>
              </h2>
              <PackageInfo tool="cli" />
            </div>
          </div>
          <p>
            Compare JSON and OpenAPI files, export reports and fail a build when
            changes cross your threshold.
          </p>
          <TerminalDemo compact />
          <div className="dl-actions">
            <DownloadButton tool="cli" />
            <Guide href="/downloads/cli">Installation guide</Guide>
          </div>
          <div className="dl-more">
            <Link className="dl-sub" href="/docs/cli">
              CLI reference
            </Link>
            <Link className="dl-sub" href="/downloads/cli#github-actions">
              GitHub Actions
            </Link>
          </div>
        </article>
      </div>
      <section className="dl-registry">
        <div>
          <h2>Published CLI</h2>
          <p>
            {registry} uses <code>compare</code>. For custom rules, use the
            downloadable package.
          </p>
        </div>
        <CopyLine value={install} label="npm install" />
      </section>
      <Catalog />
      <section>
        <h2>Compatibility</h2>
        <table>
          <thead>
            <tr>
              <th>Tool</th>
              <th>Runtime</th>
              <th>Local files</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Extension</th>
              <td>Visual Studio Code 1.90 or newer in the 1.x series</td>
              <td>VSIX · desktop</td>
            </tr>
            <tr>
              <th scope="row">CLI</th>
              <td>Node.js 20+ with npm</td>
              <td>npm archive · Windows, macOS, Linux</td>
            </tr>
          </tbody>
        </table>
      </section>
      <section>
        <h2>Frequently asked questions</h2>
        <details>
          <summary>Do I need an account?</summary>
          <p>
            Downloads and offline CLI and VS Code comparisons work without an account.
            Sign in to use the browser Workbench, including local mode.
          </p>
        </details>
        <details>
          <summary>Which CLI build should I use?</summary>
          <p>
            Use npm for the currently published <code>0.1.1</code>{" "}
            <code>compare</code> command. Download the newer{" "}
            <code>{manifest.cli.version}</code> archive for custom compatibility rules,{" "}
            <code>diff</code>, and secure developer authentication (pending npm
            publication approval).
          </p>
        </details>
        <details>
          <summary>Do my contracts leave my machine?</summary>
          <p>
            Local file comparisons run on your machine. Opening a Workbench link
            shares its contents with the browser. Hosted baselines, webhooks and
            CI reports can send data outside your machine.
          </p>
        </details>
      </section>
    </>
  );
}
