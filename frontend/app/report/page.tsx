"use client";
import { useEffect, useState } from "react";
import { format } from "@/components/studio/report";
export default function SharedReport() {
  const [body, show] = useState("Reading report…");
  useEffect(() => {
    let active: AbortController | undefined;
    function refresh() {
      active?.abort();
      const controller = (active = new AbortController());
      show("Reading report…");
      const key = location.hash.slice(1);
      if (!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(key)) {
        show("Report link missing.");
        return;
      }
      fetch("/api/v1/reports", {
        headers: { Authorization: "Bearer " + key },
        signal: controller.signal,
        credentials: "omit",
        cache: "no-store",
      })
        .then(async (r) => {
          if (!r.ok) throw Error();
          const report = await r.json();
          if (!controller.signal.aborted) show(format(report, "md"));
        })
        .catch(() => {
          if (!controller.signal.aborted)
            show("Access denied, expired or revoked.");
        });
    }
    refresh();
    window.addEventListener("hashchange", refresh);
    return () => {
      active?.abort();
      window.removeEventListener("hashchange", refresh);
    };
  }, []);
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1>Compatibility report</h1>
      <pre className="whitespace-pre-wrap break-all">{body}</pre>
    </main>
  );
}
