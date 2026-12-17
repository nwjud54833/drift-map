import { requireAdmin } from "@/lib/admin/access";
import { Commerce } from "@/components/billing/commerce";

export default async function CommercePage() {
  await requireAdmin();
  return <Commerce />;
}
