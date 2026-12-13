import Link from "next/link";

export default function NotFound() {
  return <main className="dm-state">
    <p className="font-mono">404 / DriftMap</p>
    <h1>Page not found.</h1>
    <p>Check the address or return to your workspaces.</p>
    <Link className="btn-geist-primary" href="/workbench">Open the workbench →</Link>
    <Link href="/">Back to DriftMap</Link>
  </main>;
}
