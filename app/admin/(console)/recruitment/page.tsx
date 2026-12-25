import { requireAdmin } from "@/lib/admin/server";
import { loadRecruitmentDirectory } from "./_lib/directory";
import { RecruitmentOverviewConsole } from "./RecruitmentOverviewConsole";

export const dynamic = "force-dynamic";

export default async function RecruitmentDashboardPage() {
  const ctx = await requireAdmin("/admin/recruitment", "attendance.view");
  const directory = await loadRecruitmentDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <RecruitmentOverviewConsole directory={directory} />;
}
