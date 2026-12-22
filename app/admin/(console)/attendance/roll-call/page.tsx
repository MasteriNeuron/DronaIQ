import { requireAdmin } from "@/lib/admin/server";
import { loadAttendanceDirectory } from "../_lib/directory";
import { RollCallConsole } from "./RollCallConsole";

export const dynamic = "force-dynamic";

export default async function AttendanceRollCallPage({
  searchParams,
}: {
  searchParams: Promise<{ section?: string; date?: string }>;
}) {
  const ctx = await requireAdmin("/admin/attendance/roll-call", "attendance.view");
  const directory = await loadAttendanceDirectory(
    ctx.tenantId,
    ctx.tenantName,
    ctx.role,
    ctx.userId,
  );
  const params = await searchParams;
  return (
    <RollCallConsole
      directory={directory}
      initialSectionId={params.section}
      initialDate={params.date}
    />
  );
}
