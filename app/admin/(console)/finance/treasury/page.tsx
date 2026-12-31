import { requireAdmin } from "@/lib/admin/server";
import { loadFinanceDirectory } from "../_lib/directory";
import { TreasuryConsole } from "./TreasuryConsole";

export const dynamic = "force-dynamic";

export default async function FinanceTreasuryPage() {
  const ctx = await requireAdmin("/admin/finance/treasury", "fees.view");
  const directory = await loadFinanceDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <TreasuryConsole directory={directory} />;
}
