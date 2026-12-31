import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, queryOf, reportingFor } from "@/lib/modules/reporting/http";
export const GET = tenantRoute("mis:read", "core.mis_reports", async ({ req, ctx }) => json(await reportingFor().dashboard(ctxOf(ctx), queryOf(req))));
