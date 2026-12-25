import { requireAdmin } from "@/lib/admin/server";
import { loadRecruitmentDirectory } from "../_lib/directory";
import { ReportsConsole } from "./ReportsConsole";

export const dynamic = "force-dynamic";

export default async function RecruitmentReportsPage() {
  const ctx = await requireAdmin("/admin/recruitment/reports", "attendance.view");
  const directory = await loadRecruitmentDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <ReportsConsole directory={directory} />;
}
