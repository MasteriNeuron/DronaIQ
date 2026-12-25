import { requireAdmin } from "@/lib/admin/server";
import WorkflowDashboardConsole from "./WorkflowDashboardConsole";

export default async function WorkflowsDashboardPage() {
  await requireAdmin("/admin/workflows");
  return <WorkflowDashboardConsole />;
}
