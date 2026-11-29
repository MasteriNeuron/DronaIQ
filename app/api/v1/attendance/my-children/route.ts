import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json } from "@/lib/api/errors";

/** A parent sees only the children linked to their own guardian record. */
export const GET = tenantRoute("attendance:read_own_children", "core.attendance", async ({ url, ctx, svc }) =>
  json(await svc.attendance.mySummary(ctx, "parent", filtersFrom(url, ["month"]))));
