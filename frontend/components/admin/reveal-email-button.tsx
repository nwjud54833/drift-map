"use client";

import { useState } from "react";

export interface RevealEmailButtonProps {
  targetType: "user" | "earlyAccess";
  targetId: string;
  maskedEmail: string;
}

/**
 * Displays a masked email by default and reveals the full address only on an
 * explicit admin action via POST /api/v1/admin/reveal (never passed in RSC HTML).
 */
export function RevealEmailButton({ targetType, targetId, maskedEmail }: RevealEmailButtonProps) {
  const [revealedEmail, setRevealedEmail] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  if (!maskedEmail) {
    return <span className="font-mono text-xs text-[#5E606E]">—</span>;
  }

  async function toggleReveal() {
    if (revealedEmail !== null) {
      setRevealedEmail(null);
      return;
    }

    setPending(true);
    setError(false);
    try {
      const response = await fetch("/api/v1/admin/reveal", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ targetType, id: targetId }),
      });
      if (!response.ok) {
        setError(true);
        return;
      }
      const data = (await response.json()) as { email?: string };
      if (typeof data.email === "string" && data.email.length > 0) {
        setRevealedEmail(data.email);
      } else {
        setError(true);
      }
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <span className="font-mono text-xs text-white">
        {revealedEmail ?? maskedEmail}
      </span>
      <button
        type="button"
        onClick={() => void toggleReveal()}
        disabled={pending}
        aria-label={revealedEmail ? "Hide email address" : "Reveal full email address"}
        className="btn-geist-secondary rounded px-2 py-0.5 font-mono text-[10px] text-[#9496A1] hover:text-white disabled:opacity-50"
      >
        {pending ? "…" : revealedEmail ? "Hide" : "Reveal"}
      </button>
      {error && <span className="font-mono text-[10px] text-rose-300">Unavailable</span>}
    </div>
  );
}
