import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute(["procurement:indent_create", "procurement:po_approve", "procurement:invoice_match"], "core.procurement", async ({ url, ctx, svc }) => json(await svc.intel.purchaseOrders.list(ctx, pickFilters(url, ["status"]), pageFrom(url))));

export const POST = tenantRoute("finance:budget_manage", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.purchaseOrders.create(ctx, await readJson(req)), 201));
