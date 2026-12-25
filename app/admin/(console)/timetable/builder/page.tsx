import { requireAdmin } from "@/lib/admin/server";
import { loadTimetableDirectory } from "../_lib/directory";
import { TimetableBuilderConsole } from "./TimetableBuilderConsole";

export const dynamic = "force-dynamic";

export default async function TimetableBuilderPage() {
  const ctx = await requireAdmin("/admin/timetable/builder", "attendance.view");
  const directory = await loadTimetableDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <TimetableBuilderConsole directory={directory} />;
}
