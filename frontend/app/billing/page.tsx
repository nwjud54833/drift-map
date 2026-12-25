import { dashboardEnabled } from "@/lib/saas/rollout";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { Billing } from "@/components/billing/billing";
import { PageMotion } from "@/components/motion/page-motion";

export const metadata = { title: "Usage & billing · DriftMap", robots: { index: false, follow: false } };
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ cycle?: string; plan?: string }> }) {
  const { cycle, plan } = await searchParams;
  if (!dashboardEnabled()) notFound();
  if (!(await auth())?.user?.id) redirect("/signin");
  return (
    <PageMotion variant="workspace">
      <main className="mx-auto w-full max-w-6xl px-4 pt-8 pb-16">
        <Billing initialCycle={cycle === "annual" ? "annual" : "monthly"} selectedPlan={plan} />
      </main>
    </PageMotion>
  );
}
