import { requireAdmin } from "@/lib/admin/server";
import { loadFinanceDirectory } from "../_lib/directory";
import { AccountsConsole } from "./AccountsConsole";

export const dynamic = "force-dynamic";

export default async function FinanceAccountsPage() {
  const ctx = await requireAdmin("/admin/finance/accounts", "fees.view");
  const directory = await loadFinanceDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <AccountsConsole directory={directory} />;
}
