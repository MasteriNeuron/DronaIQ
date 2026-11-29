import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute(["finance:budget_manage", "finance:budget_approve"], "core.budgets", async ({ url, ctx, svc }) => json(await svc.intel.budgets.list(ctx, pickFilters(url, ["financial_year_id"]).financial_year_id)));

export const POST = tenantRoute("finance:budget_manage", "core.budgets", async ({ req, ctx, svc }) => json(await svc.intel.budgets.create(ctx, await readJson(req)), 201));
