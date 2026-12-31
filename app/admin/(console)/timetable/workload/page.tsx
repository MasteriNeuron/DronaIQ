import { requireAdmin } from "@/lib/admin/server";
import { loadTimetableDirectory } from "../_lib/directory";
import { WorkloadReportsConsole } from "./WorkloadReportsConsole";

export const dynamic = "force-dynamic";

export default async function TimetableWorkloadPage() {
  const ctx = await requireAdmin("/admin/timetable/workload", "attendance.view");
  const directory = await loadTimetableDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <WorkloadReportsConsole directory={directory} />;
}
