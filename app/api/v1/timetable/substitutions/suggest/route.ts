import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createTimetableService } from "@/lib/modules/timetable/service";

export const POST = tenantRoute("timetable:manage", "core.timetable", async ({ req, ctx }) => {
    const svc = createTimetableService(createAdminClient());
    return json(await svc.suggestSubstitutions(ctx.tenantId, await readJson(req)));
});
