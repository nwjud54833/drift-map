import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Downloads from "@/app/downloads/page";
import Editor from "@/app/downloads/vscode/page";
import CLI from "@/app/downloads/cli/page";
import manifest from "@/lib/downloads/manifest.json";
import {
  install,
  examples,
  archiveInstall,
  registry,
} from "@/lib/downloads/commands";
import { CLI_VERSION } from "@/lib/driftmap/rule-catalog";

const directory = resolve("public/downloads");
const sums = readFileSync(resolve(directory, "SHA256SUMS.txt"), "utf8");
describe("Developer downloads", () => {
  for (const tool of ["vscode", "cli"] as const) {
    const artifact = manifest[tool];
    it(
      "serves a verified " + tool + " archive for the published download manifest",
      () => {
        const source = JSON.parse(
          readFileSync(
            resolve(
              tool === "vscode"
                ? "../extensions/vscode/package.json"
                : "../packages/driftmap/package.json",
            ),
            "utf8",
          ),
        );
        const bytes = readFileSync(resolve(directory, artifact.name));
        expect(artifact.name).toBe(
          source.name +
            "-" +
            (tool === "cli" ? manifest.cli.version : source.version) +
            (tool === "cli" ? ".tgz" : ".vsix"),
        );
        expect(artifact.requires).toBe(
          source.engines[tool === "cli" ? "node" : "vscode"],
        );
        expect(bytes.length).toBe(artifact.bytes);
        expect(createHash("sha256").update(bytes).digest("hex")).toBe(
          artifact.sha256,
        );
        expect(sums).toContain(artifact.sha256 + "  " + artifact.name);
        if (tool === "vscode")
          expect(manifest.vscode.commands).toEqual(
            source.contributes.commands.map((c: { title: string }) => c.title),
          );
        if (tool === "cli") {
          expect(CLI_VERSION).toBe(source.version);
          expect(manifest.cli.version).toBe("0.1.4");
          expect(source.version).toBe("0.2.0-rc.1");
        }
      },
    );
    it("links the same " + tool + " download from the index and guide", () => {
      const guide = renderToStaticMarkup(tool === "cli" ? <CLI /> : <Editor />);
      for (const html of [guide, renderToStaticMarkup(<Downloads />)]) {
        expect(html).toContain('download="' + artifact.name + '"');
        expect(html).toContain('href="/downloads/' + artifact.name + '"');
        expect(html).not.toContain("marketplace.visualstudio.com");
      }
      expect(guide).toContain(artifact.sha256);
    });
  }
  it("keeps Marketplace branding, licensing and the comparison command in sync", () => {
    const pkg = JSON.parse(readFileSync(resolve("../extensions/vscode/package.json"), "utf8"));
    const icon = readFileSync(resolve("../extensions/vscode", pkg.icon));
    expect([icon.readUInt32BE(16), icon.readUInt32BE(20)]).toEqual([256, 256]);
    expect(pkg.publisher + "." + pkg.name).toBe("driftmap.driftmap");
    expect(pkg.license).toBe("MIT");
    const compare = pkg.contributes.commands.find(
      (entry: { command: string }) => entry.command === "driftmap.compare",
    );
    expect(renderToStaticMarkup(<Editor />)).toContain("DriftMap: " + compare.title);
    expect(readFileSync(resolve("../extensions/vscode/README.md"), "utf8")).toContain(compare.title);
  });

  it("keeps CLI installation and release metadata aligned", () => {
    const pkg = JSON.parse(readFileSync(resolve("../packages/driftmap/package.json"), "utf8"));
    expect(pkg.name).toBe("driftmap-cli");
    expect(pkg.publishConfig.registry).toBe("https://registry.npmjs.org/");
    expect(pkg.license).toBe("MIT");
    expect(readFileSync(resolve("../packages/driftmap/README.md"), "utf8")).toContain(manifest.cli.name);
    expect(renderToStaticMarkup(<Downloads />)).toContain(manifest.cli.version);
  });

  it("distinguishes registry and archive commands", () => {
    const html = renderToStaticMarkup(<CLI />);
    expect(install).toBe("npm install --save-dev driftmap-cli@0.1.1");
    expect(html).toContain("npx " + registry + " compare");
    expect(html).toContain(archiveInstall);
    expect(html).not.toMatch(/npx driftmap\s/);
    expect(html).toContain("secrets.GITHUB_TOKEN");
    for (const { args } of examples) {
      for (const file of args
        .split(" ")
        .filter(
          (word) => /\.(json|yaml)$/.test(word) && word !== "report.json",
        )) {
        expect(html).toContain("/downloads/examples/" + file);
        expect(
          readFileSync(resolve(directory, "examples", file)).length,
        ).toBeGreaterThan(0);
      }
    }
  });
});
