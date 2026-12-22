import { tenantRoute } from "@/lib/api/v1";
import { readJson } from "@/lib/api/errors";
import { ctxOf, fileResponse, reportingFor } from "@/lib/modules/reporting/http";
export const POST = tenantRoute("mis:read", "core.mis_reports", async ({ req, ctx }) => fileResponse(await reportingFor().export(ctxOf(ctx), await readJson(req))));
