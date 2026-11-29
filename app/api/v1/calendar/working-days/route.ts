import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createCalendarService } from "@/lib/modules/calendar/service";

export const GET = tenantRoute("calendar:read", "core.calendar", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const svc = createCalendarService(createAdminClient());
    const result = await svc.getWorkingDays(ctx.tenantId, {
      from: url.searchParams.get("from") ?? "",
      to: url.searchParams.get("to") ?? "",
      academic_year: url.searchParams.get("academic_year") ?? undefined,
    });
    return json(result);
});
