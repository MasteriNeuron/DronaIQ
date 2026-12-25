import { requireAdmin } from "@/lib/admin/server";
import { loadFeesDirectory } from "../../_lib/directory";
import { CollectionsConsole } from "./CollectionsConsole";

export const dynamic = "force-dynamic";

export default async function FeesCollectionsPage() {
  const ctx = await requireAdmin("/admin/fees/collections", "fees.view");
  const directory = await loadFeesDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <CollectionsConsole directory={directory} />;
}
