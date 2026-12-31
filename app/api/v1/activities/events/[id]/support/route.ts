import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute<{ id: string }>("campus_life:record", "core.campus_life", async ({ ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.eventExtras({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id));
});

export const POST = tenantRoute<{ id: string }>("campus_life:record", "core.campus_life", async ({ req, ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.requestSupport({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.id, await readJson(req)), 201);
});
