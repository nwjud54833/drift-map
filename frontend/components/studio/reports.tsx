import { useState } from "react";
import type { ContractSnapshot } from "@/lib/contract/types";
import { format, summary } from "./report";
import type { Analysis } from "./analysis";
import { impact } from "./impact";
import { download } from "./timeline";
export default function Reports({
  a,
  b,
  result,
  links,
  cloud,
}: {
  a: Pick<ContractSnapshot, "versionLabel"> &
    Partial<Pick<ContractSnapshot, "id" | "workspaceId">>;
  b: Pick<ContractSnapshot, "versionLabel"> &
    Partial<Pick<ContractSnapshot, "id">>;
  result: Analysis;
  links: string;
  cloud: boolean;
}) {
  const [days, set] = useState(7),
    [link, share] = useState(""),
    [error, fail] = useState("");
  let consumers: string[] = [];
  try {
    consumers = impact(links, result.rows).consumers;
  } catch {
    return (
      <p role="alert">Fix invalid declarations in Impact before exporting.</p>
    );
  }
  const r = summary(result, a.versionLabel, b.versionLabel, consumers);
  async function publish() {
    try {
      fail("");
      share("");
      const res = await fetch("/api/v1/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: a.workspaceId,
          first: a.id,
          second: b.id,
          days,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw Error(data.error);
      share(location.origin + "/report#" + data.token);
    } catch (e) {
      fail(String(e));
    }
  }
  function print() {
    const win = window.open("", "_blank");
    if (!win) {
      fail("Allow the print window.");
      return;
    }
    win.opener = null;
    const pre = win.document.createElement("pre");
    pre.style.whiteSpace = "pre-wrap";
    pre.textContent = format(r, "md");
    win.document.body.append(pre);
    win.print();
  }
  return (
    <>
      <div className="tools">
        {["md", "html", "csv", "json"].map((k) => (
          <button
            key={k}
            onClick={() =>
              download(
                format(r, k),
                "compatibility." + k,
                "text/plain;charset=utf-8",
              )
            }
          >
            {k.toUpperCase()}
          </button>
        ))}
        <button onClick={print}>Print / Save PDF</button>
      </div>
      <p>
        Private by default. Check field names and version labels before
        distributing. No raw payloads. Cloud links omit version names and local
        dependency declarations.
      </p>
      {cloud ? (
        <div className="tools">
          <label>
            Expires in days{" "}
            <input
              type="number"
              min={1}
              max={30}
              value={days}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
          <button onClick={publish}>Create read-only link</button>
          <a href="/billing">Revoke in billing</a>
          {link && (
            <button onClick={() => void navigator.clipboard.writeText(link)}>
              Copy private link
            </button>
          )}
        </div>
      ) : (
        <p>Use a synced cloud workspace to create a revocable report link.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <pre>{format(r, "md")}</pre>
    </>
  );
}
