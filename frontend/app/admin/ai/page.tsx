import { requireAdmin } from "@/lib/admin/access";
import { inTransaction } from "@/lib/saas/ledger";
import { owner } from "@/lib/intelligence/service";
import { notFound } from "next/navigation";
import Dashboard from "@/components/intelligence/dashboard";
export default async function Page() {
  const { userId } = await requireAdmin();
  if (!userId) notFound();
  try {
    await inTransaction((tx) => owner(tx, userId));
  } catch {
    notFound();
  }
  return <Dashboard />;
}
