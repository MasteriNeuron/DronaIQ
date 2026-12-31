import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ ctx, params }) => {
  const service = createActivitiesService(createAdminClient());
  const actor = { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role };
  const [history, approvals] = await Promise.all([service.eventHistory(actor, params.id), service.eventApprovals(actor, params.id)]);
  return json({ history, approvals });
});
