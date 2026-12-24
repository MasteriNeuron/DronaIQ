import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createActivitiesService } from "@/lib/modules/activities/service";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => {
  const url = new URL(req.url);
  const svc = createActivitiesService(createAdminClient());
  const items = await svc.listEvents(ctx.tenantId, ctx.userId, {
    academic_session_id: url.searchParams.get("academic_session_id") ?? undefined,
    status: url.searchParams.get("status") ?? undefined,
    approval_status: url.searchParams.get("approval_status") ?? undefined,
    calendar_type: url.searchParams.get("calendar_type") ?? undefined,
    category: url.searchParams.get("category") ?? undefined,
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
    campus_id: url.searchParams.get("campus_id") ?? undefined,
  });
  return json({ items });
});

export const POST = tenantRoute("campus_life:record", "core.campus_life", async ({ req, ctx }) => {
  const svc = createActivitiesService(createAdminClient());
  const created = await svc.createEvent(
    { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
    await readJson(req),
  );
  return json(created, 201);
});
