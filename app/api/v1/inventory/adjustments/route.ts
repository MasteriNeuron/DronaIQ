import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createInventoryService } from "@/lib/modules/inventory/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) =>
  json(await createInventoryService(createAdminClient()).listAdjustments(ctx.tenantId, new URL(req.url).searchParams.get("status") ?? undefined)));

/** The first of the two people: asks for a stock adjustment. It changes nothing until a different principal approves it. */
export const POST = tenantRoute("campus_ops:write", "core.campus_ops", async ({ req, ctx }) =>
  json(await createInventoryService(createAdminClient()).requestAdjustment({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req)), 201));
