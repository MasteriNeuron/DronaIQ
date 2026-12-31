import { requireAdmin } from "@/lib/admin/server";
import { loadResultsDirectory } from "../_lib/directory";
import { PoliciesConsole } from "./PoliciesConsole";

export const dynamic = "force-dynamic";

export default async function ResultsPoliciesPage() {
  const ctx = await requireAdmin("/admin/results/policies", "attendance.view");
  const directory = await loadResultsDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <PoliciesConsole directory={directory} />;
}
