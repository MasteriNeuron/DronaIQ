import { requireAdmin } from "@/lib/admin/server";
import { loadAcademicDirectory } from "../_lib/directory";
import { AllocationsConsole } from "../_components/AllocationsConsole";

export const dynamic = "force-dynamic";

export default async function AcademicsAllocationsPage() {
  const ctx = await requireAdmin("/admin/academics/allocations", "attendance.view");
  const directory = await loadAcademicDirectory(ctx.tenantId);
  return <AllocationsConsole directory={directory} role={ctx.role} />;
}
