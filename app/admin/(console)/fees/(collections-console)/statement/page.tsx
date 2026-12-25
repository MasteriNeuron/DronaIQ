import { requireAdmin } from "@/lib/admin/server";
import { loadFeesDirectory } from "../../_lib/directory";
import { StudentStatementConsole } from "./StudentStatementConsole";

export const dynamic = "force-dynamic";

export default async function FeesStatementPage() {
  const ctx = await requireAdmin("/admin/fees/statement", "fees.view");
  const directory = await loadFeesDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <StudentStatementConsole directory={directory} />;
}
