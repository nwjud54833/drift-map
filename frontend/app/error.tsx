"use client";

import Link from "next/link";

export default function PageError({ reset }: { reset: () => void }) {
  return <main className="dm-state" role="alert">
    <p className="font-mono">DriftMap</p>
    <h1>This view couldn’t load.</h1>
    <p>Try loading the view again. If the problem continues, check your connection.</p>
    <button className="btn-geist-primary" onClick={reset}>Try again</button>
    <Link href="/">Back to DriftMap</Link>
  </main>;
}
