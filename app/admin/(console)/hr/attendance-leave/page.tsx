import { requireAdmin } from "@/lib/admin/server";
import { loadHrDirectory } from "../_lib/directory";
import { AttendanceLeaveConsole } from "./AttendanceLeaveConsole";

export const dynamic = "force-dynamic";

export default async function HrAttendanceLeavePage() {
  const ctx = await requireAdmin("/admin/hr/attendance-leave", "attendance.view");
  const directory = await loadHrDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <AttendanceLeaveConsole directory={directory} />;
}
