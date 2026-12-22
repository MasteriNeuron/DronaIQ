import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, reportingFor } from "@/lib/modules/reporting/http";
export const PATCH = tenantRoute<{ id: string }>("mis:read", "core.mis_reports", async ({ req, ctx, params }) => json(await reportingFor().schedules.setActive(ctxOf(ctx), params.id, await readJson(req))));
