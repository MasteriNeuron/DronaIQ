import { requireAdmin } from "@/lib/admin/server";
import { loadRecruitmentDirectory } from "../_lib/directory";
import { VacanciesConsole } from "./VacanciesConsole";

export const dynamic = "force-dynamic";

export default async function RecruitmentVacanciesPage() {
  const ctx = await requireAdmin("/admin/recruitment/vacancies", "attendance.view");
  const directory = await loadRecruitmentDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <VacanciesConsole directory={directory} />;
}
