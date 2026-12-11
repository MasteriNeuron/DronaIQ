import { invalidateSchool } from "@/lib/aira/server";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createAnnouncementsService } from "@/lib/modules/announcements/service";

export const GET = tenantRoute<{ id: string }>("announcements:read", "core.announcements", async ({ req, ctx, params }) => {
    const { id } = params;
    const url = new URL(req.url);
    const locale = url.searchParams.get("locale") === "hi" ? "hi" : "en";
    const svc = createAnnouncementsService(createAdminClient());
    return json(await svc.getById({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, locale));
});

export const PATCH = tenantRoute<{ id: string }>("announcements:manage", "core.announcements", async ({ req, ctx, params }) => {
  invalidateSchool(ctx.tenantId);
    const { id } = params;
    const svc = createAnnouncementsService(createAdminClient());
    return json(await svc.update({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, await readJson(req)));
});

export const DELETE = tenantRoute<{ id: string }>("announcements:manage", "core.announcements", async ({ ctx, params }) => {
  invalidateSchool(ctx.tenantId);
    const { id } = params;
    const svc = createAnnouncementsService(createAdminClient());
    return json(await svc.remove({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id));
});
