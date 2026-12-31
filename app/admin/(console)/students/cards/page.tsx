import { requireStudentModule } from "../_lib/access";
import { StudentCardsClient } from "../_components/StudentCardsClient";

export const dynamic = "force-dynamic";

export default async function StudentCardsPage() {
  const { ctx, perms } = await requireStudentModule("/admin/students/cards");
  return <StudentCardsClient tenantId={ctx.tenantId} perms={perms} />;
}
