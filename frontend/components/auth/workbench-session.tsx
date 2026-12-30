"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { WorkbenchPage } from "@/components/driftmap/workbench-page";
import { resumeWorkbenchLink, workbenchSignIn } from "@/lib/auth/workbench-return";
import { Spinner } from "@/components/ui/spinner";

// The server authorizes every page request. Also unmount the editor when an
// already open tab loses its session or changes identity in another tab.
export function WorkbenchSession({ userId, billing }: { userId: string; billing: boolean }) {
  const { data, status } = useSession();
  const [ready, setReady] = useState(false);
  const currentId = data?.user?.id;
  const expires = Date.parse(data?.expires ?? "");

  useEffect(() => {
    if (status === "loading") return;
    if (!currentId || !Number.isFinite(expires)) {
      const params = Object.fromEntries(new URLSearchParams(window.location.search));
      const review = new URLSearchParams(window.location.hash.slice(1)).get("review");
      if (review) params.review = review;
      window.location.replace(workbenchSignIn(params));
      return;
    }
    if (currentId !== userId) {
      window.location.reload();
      return;
    }

    const resume = resumeWorkbenchLink();
    if (resume && !window.location.search && !window.location.hash) {
      if (resume.startsWith("/workbench?")) {
        window.location.replace(resume);
        return;
      }
      // Fragment-only navigation does not reload. Install it before mounting
      // the editor so the local payload never travels in an HTTP request.
      window.history.replaceState(window.history.state, "", resume);
    }

    // A rolling database session can be extended in another tab. Recheck on
    // the server at expiry instead of trusting an old client-side deadline.
    let timer: number;
    function checkExpiry() {
      const remaining = expires - Date.now();
      if (remaining <= 0) {
        setReady(false);
        window.location.reload();
        return;
      }
      timer = window.setTimeout(checkExpiry, Math.min(remaining, 2_147_483_647));
    }
    setReady(true);
    checkExpiry();
    function restored(event: PageTransitionEvent) {
      if (event.persisted) window.location.reload();
    }
    window.addEventListener("pageshow", restored);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pageshow", restored);
    };
  }, [status, currentId, userId, expires]);

  if (!ready || status !== "authenticated" || currentId !== userId) {
    return (
      <main className="grid flex-1 place-items-center p-10" aria-busy="true">
        <div className="ui-spinner-center text-neutral-300">
          <Spinner variant="grid" size={24} />
          <p role="status" className="font-mono text-xs text-neutral-300">Checking session…</p>
        </div>
      </main>
    );
  }
  return <WorkbenchPage billing={billing} />;
}
