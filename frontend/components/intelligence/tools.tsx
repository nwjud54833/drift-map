"use client";
import { useState } from "react";
import { providers } from "@/lib/intelligence/shared";

export async function api(path: string, body?: unknown) {
  const res = await fetch(path, {
    cache: "no-store",
    ...(body
      ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  const json = await res.json();
  if (!res.ok) throw Error(json.error || "Request failed");
  return json;
}
export function KeyForm({
  onSubmit,
  allowed,
}: {
  onSubmit: (data: object) => Promise<string>;
  allowed?: string[];
}) {
  const [status, set] = useState("");
  return (
    <form
      method="post"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const operation = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
        const provider = form.provider.value;
        const secret = form.secret.value;
        form.secret.value = "";
        if (operation === "delete" && !confirm("Delete this credential?")) return;
        set("Checking…");
        try {
          set(
            await onSubmit({
              operation,
              provider,
              ...(secret && ["test", "save"].includes(operation ?? "") ? { secret } : {}),
            }),
          );
        } catch (err) {
          set((err as Error).message);
        }
      }}
    >
      <div className="ai-row">
        <select aria-label="Credential provider" name="provider">
          {providers
            .filter((p) => !allowed || (allowed.includes(p) && !["Local", "Compatible"].includes(p)))
            .map((p) => (
              <option key={p}>{p}</option>
            ))}
        </select>
        <input
          name="secret"
          type="password"
          placeholder="New key · blank tests saved key"
          aria-label="New key"
          autoComplete="off"
          maxLength={1024}
        />
      </div>
      <p>Test and save contact the provider’s model list. Saving replaces the previous key.</p>
      <div className="ai-row">
        {["test", "save", "disable", "delete"].map((v) => (
          <button key={v} value={v}>
            {v[0].toUpperCase() + v.slice(1)}
          </button>
        ))}
      </div>
      <p role="status">{status}</p>
    </form>
  );
}
export function download(text: string, file: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function Copy({ value }: { value: string }) {
  const [status, set] = useState("Copy");
  return (
    <button
      onClick={() =>
        navigator.clipboard.writeText(value).then(
          () => set("Copied"),
          () => set("Copy failed"),
        )
      }
    >
      {status}
    </button>
  );
}
function Code({ source }: { source: string }) {
  const [lang, ...lines] = source.split("\n"),
    value = lines.join("\n").trim();
  const extensions: Record<string, string> = {
    typescript: "ts",
    javascript: "js",
    python: "py",
    "c#": "cs",
    java: "java",
    go: "go",
    json: "json",
    http: "http",
  };
  return (
    <div className="ai-code">
      <div className="ai-row">
        <strong>{lang.slice(0, 20)} · unverified</strong>
        <Copy value={value} />
        <button
          onClick={() =>
            download(value, "driftmap." + (Object.hasOwn(extensions, lang) ? extensions[lang] : "txt"))
          }
        >
          Download
        </button>
      </div>
      <pre>
        <code>
          {value
            .split(
              /(\b(?:if|export|function|def|let|var|const|return|import|from|assert|class|func|static|new|true|false|null)\b|"[^"\n]*")/g,
            )
            .map((v, i) =>
              i % 2 ? (
                <b key={i} className={v.startsWith('"') ? "str" : ""}>
                  {v}
                </b>
              ) : (
                v
              ),
            )}
        </code>
      </pre>
    </div>
  );
}
export function Answer({ text }: { text: string }) {
  return (
    <div className="ai-answer">
      {text
        .split("```")
        .map((part, i) =>
          i % 2 ? (
            <Code key={i} source={part} />
          ) : (
            <div key={i}>
              {part
                .split("\n")
                .map((line, j) =>
                  line.startsWith("## ") ? (
                    <h3 key={j}>{line.slice(3)}</h3>
                  ) : line ? (
                    <p key={j}>
                      {line
                        .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
                        .map((t, k) =>
                          k % 2 ? (
                            t.startsWith("`") ? (
                              <code key={k}>{t.slice(1, -1)}</code>
                            ) : (
                              <strong key={k}>{t.slice(2, -2)}</strong>
                            )
                          ) : (
                            t
                          ),
                        )}
                    </p>
                  ) : null,
                )}
            </div>
          ),
        )}
    </div>
  );
}
