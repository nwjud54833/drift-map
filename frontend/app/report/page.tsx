"use client";
import { useEffect, useState } from "react";
import { format } from "@/components/studio/report";
export default function SharedReport() {
  const [body, show] = useState("Reading report…");
  useEffect(() => {
    const key = location.hash.slice(1);
    if (!/^[a-f0-9-]{36}\.[a-f0-9]{64}$/.test(key)) {
      show("Report link missing.");
      return;
    }
    fetch("/api/v1/reports", {
      headers: { Authorization: "Bearer " + key },
      credentials: "omit",
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        show(format(await r.json(), "md"));
      })
      .catch(() => show("Access denied, expired or revoked."));
  }, []);
  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <h1>Compatibility report</h1>
      <pre className="whitespace-pre-wrap break-all">{body}</pre>
    </main>
  );
}
