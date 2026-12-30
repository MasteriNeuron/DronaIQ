import { requireAdmin } from "@/lib/admin/server";
import ReportsConsole from "./ReportsConsole";

export default async function EventsReportsPage() {
  await requireAdmin("/admin/events/reports");
  return <ReportsConsole />;
}
