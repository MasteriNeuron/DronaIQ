import { tenantRoute } from "@/lib/api/v1";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ url, ctx, svc }) => misResponse(await svc.finance.trialBalance(ctx, Object.fromEntries(url.searchParams)), "trial-balance"));
