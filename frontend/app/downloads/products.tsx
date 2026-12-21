import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Download, Terminal } from "lucide-react";
import manifest from "@/lib/downloads/manifest.json";
import { CopyLine } from "./interactive";

type Tool = keyof typeof manifest;
export function PackageInfo({ tool }: { tool: Tool }) {
  const pkg = manifest[tool];
  return (
    <div className="dl-meta">
      v{pkg.version} · {tool === "cli" ? "Node.js " : "VS Code "}
      {pkg.requires} · <span>{(pkg.bytes / 1024).toFixed(1)} KiB</span>
    </div>
  );
}
export function Icon({ tool }: { tool: Tool }) {
  return tool === "vscode" ? (
    <Image
      src="/downloads/vscode.png"
      unoptimized
      width={46}
      height={46}
      alt=""
    />
  ) : (
    <span className="dl-icon">
      <Terminal size={30} aria-hidden />
    </span>
  );
}
export function DownloadButton({ tool }: { tool: Tool }) {
  const pkg = manifest[tool];
  return (
    <a
      className="dl-primary"
      download={pkg.name}
      href={"/downloads/" + pkg.name}
    >
      <Download size={16} aria-hidden />
      {tool === "cli" ? "Download CLI package" : "Download VSIX"}
    </a>
  );
}
export function ProductHeader({
  tool,
  children,
}: {
  tool: Tool;
  children: React.ReactNode;
}) {
  const editor = tool === "vscode";
  return (
    <>
      <Link href="/downloads" className="dl-back">
        ← All Downloads
      </Link>
      <header className="dl-product">
        <div>
          <Icon tool={tool} />
          <h1>{editor ? "DriftMap for Visual Studio Code" : "DriftMap CLI"}</h1>
          <p>{children}</p>
          <PackageInfo tool={tool} />
        </div>
        <DownloadButton tool={tool} />
      </header>
      <details className="dl-integrity">
        <summary>
          Verify SHA-256 · {manifest[tool].bytes.toLocaleString("en-US")} bytes
        </summary>
        <p>
          Check <code>{manifest[tool].name}</code> before installing. If the
          digest differs, discard the file.
        </p>
        <CopyLine value={manifest[tool].sha256} label="SHA-256" />
        {editor && (
          <p>
            Use <code>Get-FileHash {manifest.vscode.name}</code> in PowerShell,{" "}
            <code>shasum -a 256</code> on macOS or <code>sha256sum</code> on
            Linux with the downloaded filename.
          </p>
        )}
      </details>
    </>
  );
}
export function Guide({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={href} className="dl-guide">
      {children}
      <ArrowRight size={14} aria-hidden />
    </Link>
  );
}
