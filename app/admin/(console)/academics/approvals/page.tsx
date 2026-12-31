import { requireAdmin } from "@/lib/admin/server";
import { loadAcademicDirectory } from "../_lib/directory";
import { ApprovalsReportsConsole } from "../_components/ApprovalsReportsConsole";

export const dynamic = "force-dynamic";

export default async function AcademicsApprovalsPage() {
  const ctx = await requireAdmin("/admin/academics/approvals", "attendance.view");
  const directory = await loadAcademicDirectory(ctx.tenantId);
  return <ApprovalsReportsConsole directory={directory} />;
}
