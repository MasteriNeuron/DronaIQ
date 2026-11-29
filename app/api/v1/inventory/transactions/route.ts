import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createInventoryService } from "@/lib/modules/inventory/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createInventoryService(createAdminClient());
  const items = await svc.listTransactions(ctx.tenantId, {
    item_id: url.searchParams.get("item_id") ?? undefined,
    txn_type: url.searchParams.get("txn_type") ?? undefined,
  });
  return json({ items });
  
});

export const POST = tenantRoute("campus_ops:write", "core.campus_ops", async ({ req, ctx }) => {
  const svc = createInventoryService(createAdminClient());
  const result = await svc.recordTransaction(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(result, 201);
  
});
