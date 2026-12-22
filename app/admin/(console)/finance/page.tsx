import { requireAdmin } from "@/lib/admin/server";
import { loadFinanceDirectory } from "./_lib/directory";
import { FinanceOverviewConsole } from "./FinanceOverviewConsole";

export const dynamic = "force-dynamic";

export default async function FinanceOverviewPage() {
  const ctx = await requireAdmin("/admin/finance", "fees.view");
  const directory = await loadFinanceDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <FinanceOverviewConsole directory={directory} />;
}
