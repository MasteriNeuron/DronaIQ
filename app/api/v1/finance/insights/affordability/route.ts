import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

/** A grounded answer built only from the bank balance, the forecast and the budget line; every sentence cites a figure returned with it. */
export const POST = tenantRoute("finance:forecast_read", "core.financial_intelligence", async ({ req, ctx, svc }) => json(await svc.intel.affordability(ctx, await readJson(req))));
