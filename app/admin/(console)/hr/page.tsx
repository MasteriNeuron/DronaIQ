import { requireAdmin } from "@/lib/admin/server";
import { loadHrDirectory } from "./_lib/directory";
import { HrOverviewConsole } from "./HrOverviewConsole";

export const dynamic = "force-dynamic";

export default async function HrOverviewPage() {
  const ctx = await requireAdmin("/admin/hr", "attendance.view");
  const directory = await loadHrDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <HrOverviewConsole directory={directory} />;
}
