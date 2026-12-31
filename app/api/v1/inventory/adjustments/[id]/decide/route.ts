import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createInventoryService } from "@/lib/modules/inventory/service";

/** The second person: a principal other than the requester approves (posting the movement) or rejects. */
export const POST = tenantRoute<{ id: string }>("campus_ops:approve", "core.campus_ops", async ({ req, ctx, params }) =>
  json(await createInventoryService(createAdminClient()).decideAdjustment({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req))));
