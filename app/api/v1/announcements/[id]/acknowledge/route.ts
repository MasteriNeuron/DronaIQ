import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createAnnouncementsService } from "@/lib/modules/announcements/service";

export const POST = tenantRoute<{ id: string }>("announcements:read", "core.announcements", async ({ req, ctx, params }) => {
    const { id } = params;
    const body = req.headers.get("content-length") === "0" ? {} : await readJson(req).catch(() => ({}));
    const svc = createAnnouncementsService(createAdminClient());
    return json(await svc.acknowledge({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, body));
});
