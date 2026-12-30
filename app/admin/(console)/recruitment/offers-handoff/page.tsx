import { requireAdmin } from "@/lib/admin/server";
import { loadRecruitmentDirectory } from "../_lib/directory";
import { OffersHandoffConsole } from "./OffersHandoffConsole";

export const dynamic = "force-dynamic";

export default async function RecruitmentOffersHandoffPage() {
  const ctx = await requireAdmin("/admin/recruitment/offers-handoff", "attendance.view");
  const directory = await loadRecruitmentDirectory(ctx.tenantId, ctx.tenantName, ctx.role);

  return <OffersHandoffConsole directory={directory} />;
}
