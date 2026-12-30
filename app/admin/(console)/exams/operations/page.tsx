import { requireAdmin } from "@/lib/admin/server";
import { loadExamDirectory } from "../_lib/directory";
import { ExamOperationsConsole } from "./ExamOperationsConsole";

export const dynamic = "force-dynamic";

export default async function ExamOperationsPage() {
  const ctx = await requireAdmin("/admin/exams/operations", "attendance.view");
  const directory = await loadExamDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <ExamOperationsConsole directory={directory} />;
}
