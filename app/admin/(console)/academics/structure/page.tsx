import { requireAdmin } from "@/lib/admin/server";
import { loadAcademicDirectory } from "../_lib/directory";
import { StructureConsole } from "../_components/StructureConsole";

export const dynamic = "force-dynamic";

export default async function AcademicsStructurePage() {
  const ctx = await requireAdmin("/admin/academics/structure", "attendance.view");
  const directory = await loadAcademicDirectory(ctx.tenantId);
  return <StructureConsole directory={directory} role={ctx.role} />;
}
