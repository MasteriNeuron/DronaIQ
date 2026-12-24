import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFinanceM12Service } from "@/lib/modules/finance/m12-service";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ ctx }) => {
  const items = await createFinanceM12Service(createAdminClient()).listVouchers(ctx.tenantId);
  return json({ items });
});

export const POST = tenantRoute("finance:journal_post", "core.accounting", async ({ req, ctx }) => {
  const result = await createFinanceM12Service(createAdminClient()).createVoucher(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(result, result.replayed ? 200 : 201);
});
