import { requireAdmin } from "@/lib/admin/server";
import { loadAcademicDirectory } from "../_lib/directory";
import { ProgressConsole } from "../_components/ProgressConsole";

export const dynamic = "force-dynamic";

export default async function AcademicsProgressPage() {
  const ctx = await requireAdmin("/admin/academics/progress", "attendance.view");
  const directory = await loadAcademicDirectory(ctx.tenantId);
  return <ProgressConsole directory={directory} />;
}
