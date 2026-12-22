import { requireAdmin } from "@/lib/admin/server";
import { loadTimetableDirectory } from "./_lib/directory";
import { TimetableOverviewConsole } from "./TimetableOverviewConsole";

export const dynamic = "force-dynamic";

export default async function TimetableOverviewPage() {
  const ctx = await requireAdmin("/admin/timetable", "attendance.view");
  const directory = await loadTimetableDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <TimetableOverviewConsole directory={directory} />;
}
