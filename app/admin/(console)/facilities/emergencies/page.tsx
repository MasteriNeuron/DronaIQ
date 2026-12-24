import { requireAdmin } from "@/lib/admin/server";
import EmergenciesConsole from "./EmergenciesConsole";

export default async function FacilitiesEmergenciesPage() {
  await requireAdmin("/admin/facilities/emergencies");
  return <EmergenciesConsole />;
}
