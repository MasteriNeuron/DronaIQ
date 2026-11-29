import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";

export const POST = tenantRoute<{ id: string }>("campus_life:manage", "core.campus_life", async ({ req, ctx, params }) => {
  const { id } = params;
  const svc = createActivitiesService(createAdminClient());
  const assigned = await svc.assignHouseMember(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    id,
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(assigned, 201);
  
});
