import { tenantRoute } from "@/lib/api/v1";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute("finance:forecast_read", "core.financial_intelligence", async ({ url, ctx, svc }) => misResponse(await svc.intel.forecast.cashflow(ctx, Object.fromEntries(url.searchParams)), "cash-flow-forecast"));
