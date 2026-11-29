import { tenantRoute } from "@/lib/api/v1";
import { ApiError, filtersFrom } from "@/lib/api/errors";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute("mis:read", "core.mis_reports", async ({ url, ctx, svc }) => {
  if (ctx.role === "accountant") throw new ApiError(403, "forbidden");
  return misResponse(await svc.mis.attendanceSummary(ctx.tenantId, filtersFrom(url, ["academic_session_id", "from", "to", "format"])), "attendance-summary");
});
