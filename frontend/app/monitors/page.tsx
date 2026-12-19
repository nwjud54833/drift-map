import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { MonitorsClient } from "@/components/monitoring/monitors-client";

export const metadata = {
  title: "API Monitors · DriftMap",
  robots: { index: false, follow: false },
};

export default async function MonitorsPage() {
  const session = await auth();
  if (!session?.user?.id) redirect("/signin");
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pt-8 pb-16">
      <MonitorsClient />
    </main>
  );
}
