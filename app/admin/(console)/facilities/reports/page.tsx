import { requireAdmin } from "@/lib/admin/server";
import ReportsAndAuditConsole from "./ReportsAndAuditConsole";

export default async function FacilitiesReportsPage() {
  await requireAdmin("/admin/facilities/reports");
  return <ReportsAndAuditConsole />;
}
