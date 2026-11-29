import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json } from "@/lib/api/errors";

export const GET = tenantRoute("attendance:read_self", "core.attendance", async ({ url, ctx, svc }) =>
  json(await svc.attendance.mySummary(ctx, "student", filtersFrom(url, ["month"]))));
