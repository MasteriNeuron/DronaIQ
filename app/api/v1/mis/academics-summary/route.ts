import { tenantRoute } from "@/lib/api/v1";
import { ApiError, filtersFrom } from "@/lib/api/errors";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute("mis:read", "core.mis_reports", async ({ url, ctx, svc }) => {
  if (ctx.role === "accountant") throw new ApiError(403, "forbidden");
  return misResponse(await svc.mis.academicsSummary(ctx.tenantId, filtersFrom(url, ["exam_term_id", "format"])), "academics-summary");
});
