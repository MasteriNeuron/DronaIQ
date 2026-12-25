import { requireAdmin } from "@/lib/admin/server";
import { loadAttendanceDirectory } from "./_lib/directory";
import { AttendanceDashboardConsole } from "./AttendanceDashboardConsole";

export const dynamic = "force-dynamic";

export default async function AttendanceDashboardPage() {
  const ctx = await requireAdmin("/admin/attendance", "attendance.view");
  const directory = await loadAttendanceDirectory(
    ctx.tenantId,
    ctx.tenantName,
    ctx.role,
    ctx.userId,
  );
  return <AttendanceDashboardConsole directory={directory} />;
}
