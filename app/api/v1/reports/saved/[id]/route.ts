import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, reportingFor } from "@/lib/modules/reporting/http";
export const PUT = tenantRoute<{ id: string }>("mis:read", "core.mis_reports", async ({ req, ctx, params }) => json(await reportingFor().saved.update(ctxOf(ctx), params.id, await readJson(req))));
export const DELETE = tenantRoute<{ id: string }>("mis:read", "core.mis_reports", async ({ ctx, params }) => json(await reportingFor().saved.archive(ctxOf(ctx), params.id)));
