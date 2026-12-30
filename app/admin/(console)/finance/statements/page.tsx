import { requireAdmin } from "@/lib/admin/server";
import { loadFinanceDirectory } from "../_lib/directory";
import { StatementsConsole } from "./StatementsConsole";

export const dynamic = "force-dynamic";

export default async function FinanceStatementsPage() {
  const ctx = await requireAdmin("/admin/finance/statements", "fees.view");
  const directory = await loadFinanceDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <StatementsConsole directory={directory} />;
}
