import { pageMetadata } from "@/lib/seo/metadata";
import { ProductHeader, Guide } from "../products";
import { Installation, TerminalDemo, InstallGuide } from "../interactive";

export const metadata = pageMetadata({
  title: "DriftMap CLI | Download and installation",
  description:
    "Install driftmap-cli for Windows, macOS or Linux. Compare JSON and OpenAPI contracts, generate reports and configure CI failure thresholds.",
  canonical: "/downloads/cli",
});

export default function CLI() {
  return (
    <>
      <ProductHeader tool="cli">
        Compare contracts in your terminal. Write a machine-readable report or
        use the exit code to gate a pull request.
      </ProductHeader>
      <div className="dl-columns">
        <section id="install">
          <h2>Install the CLI</h2>
          <InstallGuide tool="cli" />
          <Installation />
        </section>
        <section>
          <h2>Command examples</h2>
          <TerminalDemo />
          <details>
            <summary>Download example inputs</summary>
            <p>
              Save these files together in your project, then run the example
              commands from that directory.
            </p>
            <div className="dl-examples">
              {[
                "before.json",
                "after.json",
                "old.json",
                "new.json",
                "v1.yaml",
                "v2.yaml",
                "rules.json",
              ].map((file) => (
                <a key={file} download href={"/downloads/examples/" + file}>
                  {file}
                </a>
              ))}
            </div>
          </details>
          <h3>Exit codes</h3>
          <dl>
            {[
              "Passed the selected threshold.",
              "Findings met the failure threshold.",
              "Check the command, paths and input format.",
            ].map((text, i) => (
              <div key={text}>
                <dt>{i}</dt>
                <dd>{text}</dd>
              </div>
            ))}
          </dl>
          <div className="dl-more">
            <Guide href="/docs/cli">CLI reference</Guide>
            <Guide href="/docs/integrations">CI integrations</Guide>
          </div>
        </section>
      </div>
      <section>
        <h2>Troubleshooting</h2>
        <details>
          <summary>Unknown command or flag</summary>
          <p>
            Run <code>npx driftmap-cli --help</code> in your project. Use{" "}
            <code>compare</code> with the public release. Install the downloaded
            package for <code>diff</code>, <code>--config</code> and <code>login</code>.
          </p>
        </details>
        <details>
          <summary>File or module not found</summary>
          <p>
            Check that Node.js and npm are on your PATH and that you’re in the
            directory containing the files. Quote paths with spaces. Install{" "}
            <code>driftmap-cli</code> by its full package name.
          </p>
        </details>
        <details>
          <summary>My report was written but CI failed</summary>
          <p>
            A report can be valid while the comparison exits with code 1.
            Inspect the findings and your <code>--fail-on</code> setting. Use{" "}
            <code>--fail-on off</code> only for reporting without a gate.
          </p>
        </details>
      </section>
    </>
  );
}
