import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { catalog } from "@/lib/saas/catalog";
import { dashboardEnabled, manualEnabled, quotaMode } from "@/lib/saas/rollout";
import { SEO_METADATA } from "@/lib/seo/metadata";
import { Pricing } from "@/components/billing/pricing";

export const metadata = SEO_METADATA.pricing;
export const dynamic = "force-dynamic";

export default async function PricingPage() {
  const [plans, session] = await Promise.all([catalog(prisma), auth()]);
  return <Pricing plans={plans} signedIn={!!session?.user?.id} manual={dashboardEnabled() && manualEnabled()} mode={quotaMode()} />;
}
