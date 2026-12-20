import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createInventoryService } from "@/lib/modules/inventory/service";

export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ req, ctx }) =>
  json(await createInventoryService(createAdminClient()).stockLevels(ctx.tenantId, new URL(req.url).searchParams.get("item_id") ?? undefined)));
