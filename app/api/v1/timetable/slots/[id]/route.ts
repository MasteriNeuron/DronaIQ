import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createTimetableService } from "@/lib/modules/timetable/service";

export const PATCH = tenantRoute<{ id: string }>("timetable:manage", "core.timetable", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createTimetableService(createAdminClient());
    return json(await svc.updateSlot({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, await readJson(req)));
});

export const DELETE = tenantRoute<{ id: string }>("timetable:manage", "core.timetable", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createTimetableService(createAdminClient());
    return json(await svc.deleteSlot({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id));
});
