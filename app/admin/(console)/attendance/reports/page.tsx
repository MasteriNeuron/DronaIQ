import { requireAdmin } from "@/lib/admin/server";
import { loadAttendanceDirectory } from "../_lib/directory";
import { AttendanceReportsConsole } from "./AttendanceReportsConsole";

export const dynamic = "force-dynamic";

export default async function AttendanceReportsPage() {
  const ctx = await requireAdmin("/admin/attendance/reports", "attendance.view");
  const directory = await loadAttendanceDirectory(
    ctx.tenantId,
    ctx.tenantName,
    ctx.role,
    ctx.userId,
  );
  return <AttendanceReportsConsole directory={directory} />;
}
