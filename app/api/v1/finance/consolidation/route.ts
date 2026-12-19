import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, json } from "@/lib/api/errors";
import { createFinanceM12Service } from "@/lib/modules/finance/m12-service";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ url, ctx }) => {
  const fyId = url.searchParams.get("financial_year_id");
  if (!fyId) throw new ApiError(400, "invalid_request", "financial_year_id is required");
  const report = await createFinanceM12Service(createAdminClient()).getCampusConsolidation(
    ctx.tenantId,
    fyId,
    url.searchParams.get("as_of") ?? undefined,
  );
  return json(report);
});
