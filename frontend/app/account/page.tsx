import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db/prisma";
import { OnboardingSurveyForm } from "@/components/driftmap/onboarding-survey-form";
import { PageMotion } from "@/components/motion/page-motion";

export const metadata = { title: "Account settings | DriftMap", robots: { index: false, follow: false } };

export default async function AccountSettings() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect("/signin");
  const profile = await prisma.userProfile.findUnique({
    where: { userId }, select: { companySize: true, primaryApiType: true, cicdTool: true },
  });
  return (
    <PageMotion variant="workspace">
      <OnboardingSurveyForm settings={{ profile, identity: session?.user?.email ?? session?.user?.name ?? "Signed in" }} />
    </PageMotion>
  );
}
