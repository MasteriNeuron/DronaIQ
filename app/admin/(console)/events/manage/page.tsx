import { requireAdmin } from "@/lib/admin/server";
import EventManageConsole from "./EventManageConsole";

export default async function EventsManagePage() {
  await requireAdmin("/admin/events/manage");
  return <EventManageConsole />;
}
