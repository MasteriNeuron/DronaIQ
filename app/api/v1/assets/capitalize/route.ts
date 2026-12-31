import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createAssetsService } from "@/lib/modules/assets/service";

/** Turns an accepted goods-receipt line into fixed assets (one per unit). Calling it again creates nothing new. */
export const POST = tenantRoute("campus_ops:write", "core.campus_ops", async ({ req, ctx }) =>
  json(await createAssetsService(createAdminClient()).capitalizeGrnLine({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req)), 201));
