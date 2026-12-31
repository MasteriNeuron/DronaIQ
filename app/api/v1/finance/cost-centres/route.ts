import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFinanceM12Service } from "@/lib/modules/finance/m12-service";

export const GET = tenantRoute("finance:statements_read", "core.accounting", async ({ ctx }) => {
  const items = await createFinanceM12Service(createAdminClient()).listCostCentres(ctx.tenantId);
  return json({ items });
});

export const POST = tenantRoute("finance:coa_manage", "core.accounting", async ({ req, ctx }) => {
  const cost_centre = await createFinanceM12Service(createAdminClient()).createCostCentre(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json({ cost_centre }, 201);
});
