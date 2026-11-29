import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createCalendarService } from "@/lib/modules/calendar/service";

export const PATCH = tenantRoute<{ id: string }>("calendar:manage", "core.calendar", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createCalendarService(createAdminClient());
    return json(
      await svc.updateEvent({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, await readJson(req)),
    );
});

export const DELETE = tenantRoute<{ id: string }>("calendar:manage", "core.calendar", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createCalendarService(createAdminClient());
    return json(await svc.deleteEvent({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id));
});
