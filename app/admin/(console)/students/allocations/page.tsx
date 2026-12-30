import { requireStudentModule } from "../_lib/access";
import { AllocationsBulkClient } from "../_components/AllocationsBulkClient";

export const dynamic = "force-dynamic";

export default async function StudentAllocationsPage() {
  const { ctx, perms } = await requireStudentModule("/admin/students/allocations");
  return <AllocationsBulkClient tenantId={ctx.tenantId} perms={perms} />;
}
