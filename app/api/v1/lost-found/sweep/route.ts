import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLostFoundService } from "@/lib/modules/lost-found/service";

export const POST = tenantRoute("lost_found:manage", "core.campus_ops", async ({ ctx }) =>
  json(await createLostFoundService(createAdminClient()).sweepUnclaimed({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role })));
