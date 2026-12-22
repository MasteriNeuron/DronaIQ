import { requireAdmin } from "@/lib/admin/server";
import { loadResultsDirectory } from "../_lib/directory";
import { ResultsPortalConsole } from "./ResultsPortalConsole";

export const dynamic = "force-dynamic";

export default async function ResultsPortalPage() {
  const ctx = await requireAdmin("/admin/results/portal", "attendance.view");
  const directory = await loadResultsDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <ResultsPortalConsole directory={directory} />;
}
