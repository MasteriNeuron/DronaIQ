import { requireAdmin } from "@/lib/admin/server";
import { loadResultsDirectory } from "./_lib/directory";
import { ResultsOverviewConsole } from "./ResultsOverviewConsole";

export const dynamic = "force-dynamic";

export default async function ResultsOverviewPage() {
  const ctx = await requireAdmin("/admin/results", "attendance.view");
  const directory = await loadResultsDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <ResultsOverviewConsole directory={directory} />;
}
