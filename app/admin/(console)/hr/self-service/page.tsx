import { requireAdmin } from "@/lib/admin/server";
import { loadHrDirectory } from "../_lib/directory";
import { SelfServiceConsole } from "./SelfServiceConsole";

export const dynamic = "force-dynamic";

export default async function HrSelfServicePage() {
  const ctx = await requireAdmin("/admin/hr/self-service", "attendance.view");
  const directory = await loadHrDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <SelfServiceConsole directory={directory} />;
}
