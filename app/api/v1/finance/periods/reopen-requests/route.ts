import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFinanceM12Service } from "@/lib/modules/finance/m12-service";

export const POST = tenantRoute("finance:journal_post", "core.accounting", async ({ req, ctx }) => {
  const request = await createFinanceM12Service(createAdminClient()).requestPeriodReopen(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json({ request }, 201);
});
