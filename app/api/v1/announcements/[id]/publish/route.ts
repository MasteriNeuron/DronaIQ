import { invalidateSchool } from "@/lib/aira/server";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createAnnouncementsService } from "@/lib/modules/announcements/service";

export const POST = tenantRoute<{ id: string }>("announcements:manage", "core.announcements", async ({ ctx, params }) => {
  invalidateSchool(ctx.tenantId);
    const { id } = params;
    const svc = createAnnouncementsService(createAdminClient());
    return json(await svc.publish({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id));
});
