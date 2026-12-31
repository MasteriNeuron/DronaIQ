import { requireAdmin } from "@/lib/admin/server";
import { loadExamDirectory } from "../_lib/directory";
import { EvaluationConsole } from "./EvaluationConsole";

export const dynamic = "force-dynamic";

export default async function ExamEvaluationPage() {
  const ctx = await requireAdmin("/admin/exams/evaluation", "attendance.view");
  const directory = await loadExamDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <EvaluationConsole directory={directory} />;
}
