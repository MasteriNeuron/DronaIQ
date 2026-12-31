import { requireAdmin } from "@/lib/admin/server";
import { CurriculumApprovalsConsole } from "../_components/CurriculumApprovalsConsole";

export const dynamic = "force-dynamic";

export default async function CurriculumApprovalsPage() {
  const ctx = await requireAdmin("/admin/curriculum/approvals", "attendance.view");
  return <CurriculumApprovalsConsole role={ctx.role} />;
}
