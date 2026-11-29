import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createActivitiesService(createAdminClient());
  const items = await svc.listHousePoints(ctx.tenantId, {
    academic_session_id: url.searchParams.get("academic_session_id") ?? undefined,
    house_id: url.searchParams.get("house_id") ?? undefined,
  });
  return json({ items });
  
});

export const POST = tenantRoute("campus_life:record", "core.campus_life", async ({ req, ctx }) => {
  const svc = createActivitiesService(createAdminClient());
  const created = await svc.awardHousePoints(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
