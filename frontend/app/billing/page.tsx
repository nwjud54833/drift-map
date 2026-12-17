import { dashboardEnabled } from "@/lib/saas/rollout";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/auth";
import { Billing } from "@/components/billing/billing";

export const metadata = { title: "Usage & billing · DriftMap", robots: { index: false, follow: false } };
export default async function BillingPage({ searchParams }: { searchParams: Promise<{ cycle?: string; plan?: string }> }) {
  const { cycle, plan } = await searchParams;
  if (!dashboardEnabled()) notFound();
  if (!(await auth())?.user?.id) redirect("/signin");
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-24 pb-16">
      <Billing initialCycle={cycle === "annual" ? "annual" : "monthly"} selectedPlan={plan} />
    </main>
  );
}
