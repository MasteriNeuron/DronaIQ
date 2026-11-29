import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createTimetableService } from "@/lib/modules/timetable/service";

export const GET = tenantRoute("timetable:read", "core.timetable", async ({ ctx }) => {
    const svc = createTimetableService(createAdminClient());
    return json({ items: await svc.listBellSchedules(ctx.tenantId) });
});

export const POST = tenantRoute("timetable:manage", "core.timetable", async ({ req, ctx }) => {
    const svc = createTimetableService(createAdminClient());
    const created = await svc.createBellSchedule(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(created, 201);
});
