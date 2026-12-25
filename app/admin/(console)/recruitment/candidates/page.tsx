import { requireAdmin } from "@/lib/admin/server";
import { loadRecruitmentDirectory } from "../_lib/directory";
import { CandidatesConsole } from "./CandidatesConsole";

export const dynamic = "force-dynamic";

export default async function RecruitmentCandidatesPage() {
  const ctx = await requireAdmin("/admin/recruitment/candidates", "attendance.view");
  const directory = await loadRecruitmentDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <CandidatesConsole directory={directory} />;
}
