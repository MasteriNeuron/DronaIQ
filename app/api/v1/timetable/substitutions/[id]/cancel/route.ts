import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createTimetableService } from "@/lib/modules/timetable/service";

export const POST = tenantRoute<{ id: string }>("timetable:manage", "core.timetable", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createTimetableService(createAdminClient());
    return json(await svc.cancelSubstitution({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id));
});
