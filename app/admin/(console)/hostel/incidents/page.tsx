import { requireAdmin } from "@/lib/admin/server";
import { IncidentsVisitorsConsole } from "./IncidentsVisitorsConsole";

export default async function HostelIncidentsPage() {
  await requireAdmin("/admin/hostel/incidents");
  return <IncidentsVisitorsConsole />;
}
