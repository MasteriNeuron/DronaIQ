import { requireAdmin } from "@/lib/admin/server";
import { loadHrDirectory } from "../_lib/directory";
import { BenefitsExitConsole } from "./BenefitsExitConsole";

export const dynamic = "force-dynamic";

export default async function HrBenefitsExitPage() {
  const ctx = await requireAdmin("/admin/hr/benefits-exit", "attendance.view");
  const directory = await loadHrDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <BenefitsExitConsole directory={directory} />;
}
