import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";

export const POST = tenantRoute("finance:forecast_read", "core.financial_intelligence", async ({ req, ctx, svc }) => json(await svc.intel.forecast.scenario(ctx, await readJson(req)), 201));
