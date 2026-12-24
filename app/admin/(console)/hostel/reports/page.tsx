import { requireAdmin } from "@/lib/admin/server";
import { ReportsAuditConsole } from "./ReportsAuditConsole";

export default async function HostelReportsPage() {
  await requireAdmin("/admin/hostel/reports");
  return <ReportsAuditConsole />;
}
