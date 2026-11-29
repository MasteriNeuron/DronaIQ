import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createAnnouncementsService } from "@/lib/modules/announcements/service";

export const GET = tenantRoute<{ id: string }>("announcements:manage", "core.announcements", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createAnnouncementsService(createAdminClient());
    return json(await svc.getStats(ctx.tenantId, id));
});
