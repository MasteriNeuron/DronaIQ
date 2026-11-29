import { tenantRoute } from "@/lib/api/v1";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute("finance:revenue_read", "core.accounting", async ({ url, ctx, svc }) => misResponse(await svc.finance.revenueAnalytics(ctx, Object.fromEntries(url.searchParams)), "revenue-analytics"));
