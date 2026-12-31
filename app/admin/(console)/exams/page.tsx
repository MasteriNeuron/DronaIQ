import { requireAdmin } from "@/lib/admin/server";
import { loadExamDirectory } from "./_lib/directory";
import { ExamsOverviewConsole } from "./ExamsOverviewConsole";

export const dynamic = "force-dynamic";

export default async function ExamsOverviewPage() {
  const ctx = await requireAdmin("/admin/exams", "attendance.view");
  const directory = await loadExamDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <ExamsOverviewConsole directory={directory} />;
}
