import { requireAdmin } from "@/lib/admin/server";
import { loadFinanceDirectory } from "../_lib/directory";
import { JournalsConsole } from "./JournalsConsole";

export const dynamic = "force-dynamic";

export default async function FinanceJournalsPage() {
  const ctx = await requireAdmin("/admin/finance/journals", "fees.view");
  const directory = await loadFinanceDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <JournalsConsole directory={directory} />;
}
