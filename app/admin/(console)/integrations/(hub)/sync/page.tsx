import { requireAdmin } from "@/lib/admin/server";
import { SyncMappingsClient } from "../../_components/SyncMappingsClient";

export default async function IntegrationsSyncPage() {
  await requireAdmin("/admin/integrations/sync");
  return <SyncMappingsClient />;
}
