import { requireAdmin } from "@/lib/admin/server";
import { loadHrDirectory } from "../_lib/directory";
import { PayrollConsole } from "./PayrollConsole";

export const dynamic = "force-dynamic";

export default async function HrPayrollPage() {
  const ctx = await requireAdmin("/admin/hr/payroll", "attendance.view");
  const directory = await loadHrDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <PayrollConsole directory={directory} />;
}
