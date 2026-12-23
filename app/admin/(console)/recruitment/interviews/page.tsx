import { requireAdmin } from "@/lib/admin/server";
import { loadRecruitmentDirectory } from "../_lib/directory";
import { InterviewsConsole } from "./InterviewsConsole";

export const dynamic = "force-dynamic";

export default async function RecruitmentInterviewsPage() {
  const ctx = await requireAdmin("/admin/recruitment/interviews", "attendance.view");
  const directory = await loadRecruitmentDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <InterviewsConsole directory={directory} />;
}
