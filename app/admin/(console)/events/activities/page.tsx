import { requireAdmin } from "@/lib/admin/server";
import ActivitiesConsole from "./ActivitiesConsole";

export default async function EventsActivitiesPage() {
  await requireAdmin("/admin/events/activities");
  return <ActivitiesConsole />;
}
