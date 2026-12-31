import { requireAdmin } from "@/lib/admin/server";
import { PersonalAttendanceConsole } from "./PersonalAttendanceConsole";

export const dynamic = "force-dynamic";

export default async function PersonalAttendancePage() {
  const ctx = await requireAdmin("/admin/attendance/calendar", "attendance.view");
  return <PersonalAttendanceConsole tenantName={ctx.tenantName} />;
}
