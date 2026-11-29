import { tenantRoute } from "@/lib/api/v1";
import { ApiError, filtersFrom, json } from "@/lib/api/errors";

export const GET = tenantRoute("attendance:read", "core.attendance", async ({ url, ctx, svc }) => {
  if (ctx.role === "teacher") throw new ApiError(403, "forbidden");
  return json(await svc.attendance.chronicAbsentees(ctx.tenantId, filtersFrom(url, ["academic_session_id", "threshold_pct", "consecutive_days", "min_days", "as_of"])));
});
