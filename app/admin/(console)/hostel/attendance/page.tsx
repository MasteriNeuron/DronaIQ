import { requireAdmin } from "@/lib/admin/server";
import { AttendanceConsole } from "./AttendanceConsole";

export default async function HostelAttendancePage() {
  await requireAdmin("/admin/hostel/attendance");
  return <AttendanceConsole />;
}
