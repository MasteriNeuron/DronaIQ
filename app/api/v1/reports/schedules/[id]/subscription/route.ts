import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, reportingFor } from "@/lib/modules/reporting/http";
export const POST = tenantRoute<{ id: string }>("mis:read", "core.mis_reports", async ({ ctx, params }) => json(await reportingFor().schedules.subscribe(ctxOf(ctx), params.id)));
export const DELETE = tenantRoute<{ id: string }>("mis:read", "core.mis_reports", async ({ ctx, params }) => json(await reportingFor().schedules.unsubscribe(ctxOf(ctx), params.id)));
