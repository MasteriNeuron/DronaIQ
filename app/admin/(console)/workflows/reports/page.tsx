import { requireAdmin } from "@/lib/admin/server";
import ReportsConsole from "./ReportsConsole";

export default async function WorkflowReportsPage() {
  await requireAdmin("/admin/workflows/reports");
  return <ReportsConsole />;
}
