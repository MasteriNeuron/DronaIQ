import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createCalendarService } from "@/lib/modules/calendar/service";

export const GET = tenantRoute("calendar:read", "core.calendar", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const svc = createCalendarService(createAdminClient());
    const events = await svc.listEvents(ctx.tenantId, {
      academic_year: url.searchParams.get("academic_year") ?? undefined,
      event_type: url.searchParams.get("event_type") ?? undefined,
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
      viewer_role: ctx.role,
      viewer_id: ctx.userId,
    });
    return json({ items: events });
});

export const POST = tenantRoute("calendar:manage", "core.calendar", async ({ req, ctx }) => {
    const svc = createCalendarService(createAdminClient());
    const result = await svc.createEvent(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(result, 201);
});
