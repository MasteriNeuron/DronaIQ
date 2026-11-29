import { tenantRoute } from "@/lib/api/v1";
import { misResponse } from "@/lib/api/mis";

export const GET = tenantRoute(["finance:budget_manage", "finance:budget_approve"], "core.budgets", async ({ url, ctx, svc }) => misResponse(await svc.intel.budgets.variance(ctx, Object.fromEntries(url.searchParams)), "budget-variance"));
