import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFinanceM12Service } from "@/lib/modules/finance/m12-service";

export const POST = tenantRoute("finance:journal_post", "core.accounting", async ({ req, ctx }) => {
  const ct = req.headers.get("content-type") ?? "";
  const body = ct.includes("application/json") ? await readJson(req) : {};
  const result = await createFinanceM12Service(createAdminClient()).runRecurringJournals(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    body,
  );
  return json(result);
});
