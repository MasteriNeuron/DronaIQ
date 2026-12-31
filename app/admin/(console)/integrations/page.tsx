import { Locked } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { OverviewCatalogueClient } from "./_components/OverviewCatalogueClient";

export const dynamic = "force-dynamic";

const INTEGRATION_PLUGINS = ["whatsapp_hub", "tally_connector", "attendance_adms", "transport_compliance"] as const;

export default async function IntegrationsOverviewPage() {
  const ctx = await requireAdmin("/admin/integrations", "integrations.view");
  if (!INTEGRATION_PLUGINS.some((p) => ctx.active.has(p))) return <Locked plugin="whatsapp_hub" />;
  return <OverviewCatalogueClient />;
}
