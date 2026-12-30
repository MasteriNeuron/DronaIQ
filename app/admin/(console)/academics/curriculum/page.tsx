import { requireAdmin } from "@/lib/admin/server";
import { loadAcademicDirectory } from "../_lib/directory";
import { CurriculumConsole } from "../_components/CurriculumConsole";

export const dynamic = "force-dynamic";

export default async function AcademicsCurriculumPage() {
  const ctx = await requireAdmin("/admin/academics/curriculum", "attendance.view");
  const directory = await loadAcademicDirectory(ctx.tenantId);
  return <CurriculumConsole directory={directory} role={ctx.role} />;
}
