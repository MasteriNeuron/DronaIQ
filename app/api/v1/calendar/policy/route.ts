import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createCalendarService } from "@/lib/modules/calendar/service";

export const GET = tenantRoute("calendar:read", "core.calendar", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const year = url.searchParams.get("academic_year") ?? "2026-27";
    const svc = createCalendarService(createAdminClient());
    return json(await svc.getPolicy(ctx.tenantId, year));
});

export const PUT = tenantRoute("calendar:manage", "core.calendar", async ({ req, ctx }) => {
    const svc = createCalendarService(createAdminClient());
    const result = await svc.upsertPolicy(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(result);
});
