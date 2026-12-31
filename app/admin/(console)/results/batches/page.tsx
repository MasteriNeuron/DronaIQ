import { requireAdmin } from "@/lib/admin/server";
import { loadResultsDirectory } from "../_lib/directory";
import { BatchesConsole } from "./BatchesConsole";

export const dynamic = "force-dynamic";

export default async function ResultsBatchesPage() {
  const ctx = await requireAdmin("/admin/results/batches", "attendance.view");
  const directory = await loadResultsDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <BatchesConsole directory={directory} />;
}
