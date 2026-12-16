import { Suspense } from "react";
import { redirect } from "next/navigation";
import { dashboardEnabled } from "@/lib/saas/rollout";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { SEO_METADATA } from "@/lib/seo/metadata";
import { WorkbenchPage } from "@/components/driftmap/workbench-page";

export const metadata = SEO_METADATA.workbench;

export default async function WorkbenchRoute() {
  const session = await auth();
  if (session?.user?.id) {
    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { surveyCompleted: true },
    });
    if (user && !user.surveyCompleted) redirect("/onboarding");
  }

  return (
    // `WorkbenchPage` reads `?view=graph` through `useSearchParams`, which needs a
    // Suspense boundary so the shell can stream before the query resolves.
    <Suspense fallback={<WorkbenchLoading />}>
      <WorkbenchPage billing={dashboardEnabled()} />
    </Suspense>
  );
}

function WorkbenchLoading() {
  return (
    <main id="view-workbench" className="relative z-10 flex-1 grid place-items-center p-16" aria-busy="true">
      <p className="font-mono text-xs text-[#5E606E]" role="status" aria-live="polite">Opening the workbench…</p>
    </main>
  );
}
