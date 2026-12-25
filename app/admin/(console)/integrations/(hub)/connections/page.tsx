import { requireAdmin } from "@/lib/admin/server";
import { ConnectionsClient } from "../../_components/ConnectionsClient";

export default async function IntegrationsConnectionsPage() {
  await requireAdmin("/admin/integrations/connections");
  return <ConnectionsClient />;
}
