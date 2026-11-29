import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

/** Principal only (lock, close or reopen a locked period). The database checks the caller's role again. */
export const POST = tenantRoute<{ id: string }>("finance:period_close", "core.accounting", async ({ req, ctx, svc, params }) =>
  json(await svc.finance.setPeriodStatus(ctx, idOr404(params.id), await readJson(req).catch(() => ({ action: "close" })))));
