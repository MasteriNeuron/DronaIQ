import { requireAdmin } from "@/lib/admin/server";
import { OverviewCatalogueClient } from "../../_components/OverviewCatalogueClient";

export default async function IntegrationsOverviewPage() {
  await requireAdmin("/admin/integrations/hub");
  return <OverviewCatalogueClient />;
}
