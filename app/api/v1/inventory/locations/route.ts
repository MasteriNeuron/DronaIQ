import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createInventoryService } from "@/lib/modules/inventory/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ ctx }) => json(await createInventoryService(createAdminClient()).listLocations(ctx.tenantId)));

export const POST = tenantRoute("campus_ops:write", "core.campus_ops", async ({ req, ctx }) =>
  json(await createInventoryService(createAdminClient()).saveLocation({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req)), 201));
