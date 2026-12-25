import { requireAdmin } from "@/lib/admin/server";
import { loadCurriculumDirectory } from "./_lib/directory";
import { CurriculumDashboardConsole } from "./_components/CurriculumDashboardConsole";

export const dynamic = "force-dynamic";

export default async function CurriculumDashboardPage() {
  const ctx = await requireAdmin("/admin/curriculum", "attendance.view");
  const directory = await loadCurriculumDirectory(ctx.tenantId);
  return <CurriculumDashboardConsole directory={directory} role={ctx.role} />;
}
