import { requireAdmin } from "@/lib/admin/server";
import { loadHrDirectory } from "../_lib/directory";
import { EmployeesConsole } from "./EmployeesConsole";

export const dynamic = "force-dynamic";

export default async function HrEmployeesPage() {
  const ctx = await requireAdmin("/admin/hr/employees", "attendance.view");
  const directory = await loadHrDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <EmployeesConsole directory={directory} />;
}
