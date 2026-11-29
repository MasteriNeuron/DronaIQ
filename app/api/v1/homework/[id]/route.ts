import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHomeworkService } from "@/lib/modules/homework/service";

export const GET = tenantRoute<{ id: string }>("homework:read", "core.homework", async ({ req, ctx, params }) => {
    const { id } = params;
    const url = new URL(req.url);
    const locale = url.searchParams.get("locale") === "hi" ? "hi" : "en";
    const svc = createHomeworkService(createAdminClient());
    return json(await svc.getById({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, locale));
});

export const PATCH = tenantRoute<{ id: string }>("homework:manage", "core.homework", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createHomeworkService(createAdminClient());
    return json(await svc.update({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id, await readJson(req)));
});

export const DELETE = tenantRoute<{ id: string }>("homework:manage", "core.homework", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createHomeworkService(createAdminClient());
    return json(await svc.remove({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, id));
});
