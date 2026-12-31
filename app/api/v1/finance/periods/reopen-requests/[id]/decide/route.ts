import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFinanceM12Service } from "@/lib/modules/finance/m12-service";

export const POST = tenantRoute<{ id: string }>("finance:period_close", "core.accounting", async ({ req, ctx, params }) => {
  const result = await createFinanceM12Service(createAdminClient()).decidePeriodReopen(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    params.id,
    await readJson(req),
  );
  return json(result);
});
