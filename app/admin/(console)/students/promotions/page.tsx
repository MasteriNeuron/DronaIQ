import { requireStudentModule } from "../_lib/access";
import { PromotionsTransfersClient } from "../_components/PromotionsTransfersClient";

export const dynamic = "force-dynamic";

export default async function StudentPromotionsPage() {
  const { ctx, perms } = await requireStudentModule("/admin/students/promotions");
  return <PromotionsTransfersClient tenantId={ctx.tenantId} perms={perms} />;
}
