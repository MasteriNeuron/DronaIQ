import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("finance:reconcile", "core.reconciliation", async ({ url, ctx, svc }) =>
  json(await svc.finance.reconciliation.lines(ctx, { match_status: "exception", ...pickFilters(url, ["bank_account_id"]) }, pageFrom(url))));
