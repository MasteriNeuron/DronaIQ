import { requireAdmin } from "@/lib/admin/server";
import { loadAcademicDirectory } from "./_lib/directory";
import { AcademicsOverviewConsole } from "./_components/AcademicsOverviewConsole";

export const dynamic = "force-dynamic";

export default async function AcademicsOverviewPage() {
  const ctx = await requireAdmin("/admin/academics", "attendance.view");
  const directory = await loadAcademicDirectory(ctx.tenantId);
  return <AcademicsOverviewConsole directory={directory} role={ctx.role} />;
}
