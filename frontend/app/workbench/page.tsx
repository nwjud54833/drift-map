import { redirect } from "next/navigation";
import { dashboardEnabled } from "@/lib/saas/rollout";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { SEO_METADATA } from "@/lib/seo/metadata";
import { WorkbenchSession } from "@/components/auth/workbench-session";
import { workbenchSignIn, workbenchFragment } from "@/lib/auth/workbench-return";

export const metadata = SEO_METADATA.workbench;

export default async function WorkbenchRoute({ searchParams }: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await auth();
  const userId = session?.user?.id;
  const params = await searchParams;
  if (!userId) redirect(workbenchSignIn(params));

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { surveyCompleted: true },
  });
  if (!user) redirect(workbenchSignIn(params));
  if (!user.surveyCompleted) redirect("/onboarding" + workbenchFragment(params));

  return <WorkbenchSession userId={userId} billing={dashboardEnabled()} />;
}
