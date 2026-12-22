import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, reportingFor } from "@/lib/modules/reporting/http";
export const GET = tenantRoute("mis:read", "core.mis_reports", async ({ ctx }) => json(await reportingFor().schedules.list(ctxOf(ctx))));
export const POST = tenantRoute("mis:read", "core.mis_reports", async ({ req, ctx }) => json(await reportingFor().schedules.create(ctxOf(ctx), await readJson(req)), 201));
