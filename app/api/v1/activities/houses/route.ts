import { tenantRoute } from "@/lib/api/v1";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ ctx }) => {
  const svc = createActivitiesService(createAdminClient());
  return json({ items: await svc.listHouses(ctx.tenantId) });
  
});

export const POST = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => {
  const svc = createActivitiesService(createAdminClient());
  const created = await svc.createHouse(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
    extractAndHashClientIp(req),
  );
  return json(created, 201);
  
});
