import { requireAdmin } from "@/lib/admin/server";
import CalendarConsole from "./CalendarConsole";

export default async function EventsCalendarPage() {
  await requireAdmin("/admin/events/calendar");
  return <CalendarConsole />;
}
