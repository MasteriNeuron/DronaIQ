import { requireAdmin } from "@/lib/admin/server";
import { EXT_PAGE_DUTIES } from "../_lib/duty-policy";
import { checkExtendedDayDuty } from "../_lib/server-guard";
import { ExtAccessDenied } from "../_components/ExtAccessDenied";
import AttendanceRollCallClient from "../_components/AttendanceRollCallClient";

const ROUTE = "/admin/extended-day/attendance" as const;

export default async function Page() {
  const ctx = await requireAdmin("/admin/extended-day/attendance");
  const requiredDuties = EXT_PAGE_DUTIES[ROUTE];
  const gate = await checkExtendedDayDuty(ctx, requiredDuties);
  if (!gate.allowed) {
    return <ExtAccessDenied area="Extended-Day Attendance Roll Call" requiredDuties={requiredDuties} />;
  }
  return <AttendanceRollCallClient />;
}
