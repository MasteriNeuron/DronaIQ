import { requireAdmin } from "@/lib/admin/server";
import { loadResultsDirectory } from "../_lib/directory";
import { ReportCardsConsole } from "./ReportCardsConsole";

export const dynamic = "force-dynamic";

export default async function ReportCardsPage() {
  const ctx = await requireAdmin("/admin/results/report-cards", "attendance.view");
  const directory = await loadResultsDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <ReportCardsConsole directory={directory} />;
}
