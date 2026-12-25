import { requireAdmin } from "@/lib/admin/server";
import { IncidentsEventsClient } from "../../_components/IncidentsEventsClient";

export default async function IntegrationsEventsPage() {
  await requireAdmin("/admin/integrations/events");
  return <IncidentsEventsClient />;
}
