import { requireAdmin } from "@/lib/admin/server";
import { loadTimetableDirectory } from "../_lib/directory";
import { SubstitutionsConsole } from "./SubstitutionsConsole";

export const dynamic = "force-dynamic";

export default async function TimetableSubstitutionsPage() {
  const ctx = await requireAdmin("/admin/timetable/substitutions", "attendance.view");
  const directory = await loadTimetableDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <SubstitutionsConsole directory={directory} />;
}
