import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const POST = tenantRoute<{ id: string }>("campus_life:record", "core.campus_life", async ({ req, ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.inviteGuest({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req)), 201);
});
