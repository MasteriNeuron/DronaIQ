import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("procurement:invoice_match", "core.procurement", async ({ url, ctx, svc }) => json(await svc.intel.invoices.list(ctx, pickFilters(url, ["match_status", "payment_status"]), pageFrom(url))));

export const POST = tenantRoute("procurement:invoice_match", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.invoices.create(ctx, await readJson(req)), 201));
