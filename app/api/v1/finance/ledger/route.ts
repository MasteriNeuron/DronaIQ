import { tenantRoute } from "@/lib/api/v1";
import { pageFrom } from "@/lib/api/errors";
import { misResponse } from "@/lib/api/mis";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ url, ctx, svc }) =>
  misResponse(await svc.finance.ledger(ctx, pickFilters(url, ["account_id", "from", "to", "source_type"]), pageFrom(url), url.searchParams.get("format") ?? "json"), "ledger"));
