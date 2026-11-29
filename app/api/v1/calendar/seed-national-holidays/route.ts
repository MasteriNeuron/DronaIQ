import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createCalendarService } from "@/lib/modules/calendar/service";

export const POST = tenantRoute("calendar:manage", "core.calendar", async ({ req, ctx }) => {
    const svc = createCalendarService(createAdminClient());
    const result = await svc.seedNationalHolidays(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(result, 201);
});
