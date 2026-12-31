import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, fileResponse, queryOf, reportingFor } from "@/lib/modules/reporting/http";
export const GET = tenantRoute<{ id: string }>("mis:read", "core.mis_reports", async ({ req, ctx, params }) => {
  const f = queryOf(req).format;
  if (f === "csv" || f === "xlsx") return fileResponse(await reportingFor().runs.download(ctxOf(ctx), params.id, f));
  return json(await reportingFor().runs.get(ctxOf(ctx), params.id));
});
