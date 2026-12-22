import { requireAdmin } from "@/lib/admin/server";
import { loadExamDirectory } from "../_lib/directory";
import { QuestionBankConsole } from "./QuestionBankConsole";

export const dynamic = "force-dynamic";

export default async function QuestionBankPage() {
  const ctx = await requireAdmin("/admin/exams/question-bank", "attendance.view");
  const directory = await loadExamDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <QuestionBankConsole directory={directory} />;
}
