import { requireAdmin } from "@/lib/admin/server";
import { WebhooksDeliveriesClient } from "../../_components/WebhooksDeliveriesClient";

export default async function IntegrationsWebhooksPage() {
  await requireAdmin("/admin/integrations/webhooks");
  return <WebhooksDeliveriesClient />;
}
