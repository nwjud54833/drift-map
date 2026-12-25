"use client";

import { useEffect, useRef, useState } from "react";
import { CodeBlockReveal } from "@/components/motion/code-block-reveal";

export function CodeBlock({
  code,
  language,
  label,
}: {
  code: string;
  language: string;
  label?: string;
}) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function handleCopy() {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    try {
      await navigator.clipboard.writeText(code);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
    timerRef.current = window.setTimeout(() => setStatus("idle"), 1800);
  }

  return (
    <CodeBlockReveal>
      <div className="dm-docs-code">
        <div className="dm-docs-code-head">
          <span>{label ?? language}</span>
          <button type="button" onClick={() => void handleCopy()} aria-live="polite">
            {status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "Copy"}
          </button>
        </div>
        <pre>
          <code data-language={language}>{code}</code>
        </pre>
      </div>
    </CodeBlockReveal>
  );
}
