import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  const service = createActivitiesService(createAdminClient());
  return json(await service.auditList({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, Object.fromEntries(new URL(req.url).searchParams)));
});
