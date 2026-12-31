import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, fileResponse, queryOf, reportingFor } from "@/lib/modules/reporting/http";

/** GET runs it on screen; GET ?format=csv|xlsx downloads it (and counts as an export). */
export const GET = tenantRoute<{ id: string }>("mis:read", "core.mis_reports", async ({ req, ctx, params }) => {
  const f = queryOf(req).format;
  if (f === "csv" || f === "xlsx") return fileResponse(await reportingFor().saved.export(ctxOf(ctx), params.id, f));
  return json(await reportingFor().saved.run(ctxOf(ctx), params.id));
});
