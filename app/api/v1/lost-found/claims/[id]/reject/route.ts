import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLostFoundService } from "@/lib/modules/lost-found/service";

export const POST = tenantRoute<{ id: string }>("lost_found:manage", "core.campus_ops", async ({ req, ctx, params }) =>
  json(await createLostFoundService(createAdminClient()).rejectClaim({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, extractAndHashClientIp(req))));
