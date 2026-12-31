import { requireAdmin } from "@/lib/admin/server";
import { loadCurriculumDirectory } from "../_lib/directory";
import { LessonPlannerConsole } from "../_components/LessonPlannerConsole";

export const dynamic = "force-dynamic";

export default async function CurriculumPlannerPage() {
  const ctx = await requireAdmin("/admin/curriculum/planner", "attendance.view");
  const directory = await loadCurriculumDirectory(ctx.tenantId);
  return <LessonPlannerConsole directory={directory} />;
}
