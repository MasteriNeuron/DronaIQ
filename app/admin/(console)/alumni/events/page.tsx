import { requireAdmin } from "@/lib/admin/server";
import EventsConsole from "./EventsConsole";

export default async function AlumniEventsPage() {
  await requireAdmin("/admin/alumni/events");
  return <EventsConsole />;
}
