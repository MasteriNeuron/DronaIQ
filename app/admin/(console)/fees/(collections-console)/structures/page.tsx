import { requireAdmin } from "@/lib/admin/server";
import { loadFeesDirectory } from "../../_lib/directory";
import { StructuresConsole } from "./StructuresConsole";

export const dynamic = "force-dynamic";

export default async function FeesStructuresPage() {
  const ctx = await requireAdmin("/admin/fees/structures", "fees.view");
  const directory = await loadFeesDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <StructuresConsole directory={directory} />;
}
