import { requireAdmin } from "@/lib/admin/server";
import EventsDashboardConsole from "./EventsDashboardConsole";

export default async function EventsDashboardPage() {
  await requireAdmin("/admin/events");
  return <EventsDashboardConsole />;
}
