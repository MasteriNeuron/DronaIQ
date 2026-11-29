import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom } from "@/lib/api/errors";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute("mis:read", "core.mis_reports", async ({ url, ctx, svc }) => {
  return misResponse(await svc.mis.financialSummary(ctx.tenantId, filtersFrom(url, ["academic_session_id", "from", "to", "format"])), "financial-summary");
});
