import { requireAdmin } from "@/lib/admin/server";
import { loadCurriculumDirectory } from "../_lib/directory";
import { SyllabusPlannerConsole } from "../_components/SyllabusPlannerConsole";

export const dynamic = "force-dynamic";

export default async function CurriculumSyllabusPage() {
  const ctx = await requireAdmin("/admin/curriculum/syllabus", "attendance.view");
  const directory = await loadCurriculumDirectory(ctx.tenantId);
  return <SyllabusPlannerConsole directory={directory} role={ctx.role} />;
}
