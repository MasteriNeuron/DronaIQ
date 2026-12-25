import { requireAdmin } from "@/lib/admin/server";
import ReportsAuditConsole from "./ReportsAuditConsole";

export default async function AlumniReportsPage() {
  await requireAdmin("/admin/alumni/reports");
  return <ReportsAuditConsole />;
}
