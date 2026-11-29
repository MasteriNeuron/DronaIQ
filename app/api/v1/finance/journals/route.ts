import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ url, ctx, svc }) =>
  json(await svc.finance.journals.list(ctx, pickFilters(url, ["financial_year_id", "source_type", "status"]), pageFrom(url))));

export const POST = tenantRoute("finance:journal_post", "core.accounting", async ({ req, ctx, svc }) => json(await svc.finance.journals.post(ctx, await readJson(req)), 201));
