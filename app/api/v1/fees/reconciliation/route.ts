import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createFeesService } from "@/lib/modules/fees/service";

export const GET = tenantRoute("fees:reconcile", "core.fees", async ({ ctx }) => {
  const items = await createFeesService(createAdminClient()).listReconciliationRuns(ctx.tenantId);
  return json({ items });
});

export const POST = tenantRoute("fees:reconcile", "core.fees", async ({ req, ctx }) => {
  const result = await createFeesService(createAdminClient()).reconcileSettlement(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(result, 201);
});
