import { requireAdmin } from "@/lib/admin/server";
import { loadExamDirectory } from "../_lib/directory";
import { ExamPortalPreviewConsole } from "./ExamPortalPreviewConsole";

export const dynamic = "force-dynamic";

export default async function ExamPortalPreviewPage() {
  const ctx = await requireAdmin("/admin/exams/portal", "attendance.view");
  const directory = await loadExamDirectory(ctx.tenantId, ctx.tenantName, ctx.role);
  return <ExamPortalPreviewConsole directory={directory} />;
}
