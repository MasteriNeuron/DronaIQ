import { requireAdmin } from "@/lib/admin/server";
import { loadFeesDirectory } from "../../_lib/directory";
import { GovernanceConsole } from "./GovernanceConsole";

export const dynamic = "force-dynamic";

export default async function FeesGovernancePage() {
  const ctx = await requireAdmin("/admin/fees/governance", "fees.view");
  const directory = await loadFeesDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <GovernanceConsole directory={directory} />;
}
