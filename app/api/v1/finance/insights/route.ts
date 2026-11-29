import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

export const GET = tenantRoute("finance:forecast_read", "core.financial_intelligence", async ({ url, ctx, svc }) => json(await svc.intel.insights(ctx, Object.fromEntries(url.searchParams))));
