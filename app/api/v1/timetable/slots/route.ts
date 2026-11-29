import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createTimetableService } from "@/lib/modules/timetable/service";

export const GET = tenantRoute("timetable:read", "core.timetable", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const dayParam = url.searchParams.get("day_of_week");
    const dayOfWeek = dayParam ? Number(dayParam) : undefined;
    const svc = createTimetableService(createAdminClient());
    const items = await svc.listSlots(ctx.tenantId, {
      academic_session_id: url.searchParams.get("academic_session_id") ?? undefined,
      section_id: url.searchParams.get("section_id") ?? undefined,
      staff_id: url.searchParams.get("staff_id") ?? undefined,
      day_of_week: dayOfWeek && Number.isInteger(dayOfWeek) ? dayOfWeek : undefined,
    });
    return json({ items });
});

export const POST = tenantRoute("timetable:manage", "core.timetable", async ({ req, ctx }) => {
    const svc = createTimetableService(createAdminClient());
    const created = await svc.createSlot(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(created, 201);
});
