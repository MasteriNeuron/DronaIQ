import { tenantRoute } from "@/lib/api/v1";
import { ApiError, filtersFrom, json } from "@/lib/api/errors";

/** Principal's 9 AM pulse. School-wide, so not available to teachers. */
export const GET = tenantRoute("attendance:read", "core.attendance", async ({ url, ctx, svc }) => {
  if (ctx.role === "teacher") throw new ApiError(403, "forbidden");
  return json(await svc.attendance.pulse(ctx.tenantId, filtersFrom(url, ["date", "low_pct"])));
});
