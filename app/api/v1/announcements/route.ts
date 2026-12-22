import { invalidateSchool } from "@/lib/aira/server";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createAnnouncementsService } from "@/lib/modules/announcements/service";

export const GET = tenantRoute("announcements:read", "core.announcements", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const svc = createAnnouncementsService(createAdminClient());
    const locale = url.searchParams.get("locale") === "hi" ? "hi" : "en";
    const limitParam = Number(url.searchParams.get("limit") ?? 20);
    const result = await svc.list(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      {
        category: url.searchParams.get("category") ?? undefined,
        priority: url.searchParams.get("priority") ?? undefined,
        tag: url.searchParams.get("tag") ?? undefined,
        status: url.searchParams.get("status") ?? undefined,
        locale,
        cursor: url.searchParams.get("cursor") ?? undefined,
        limit: Number.isFinite(limitParam) ? limitParam : 20,
      },
    );
    return json(result);
});

export const POST = tenantRoute("announcements:manage", "core.announcements", async ({ req, ctx }) => {
  invalidateSchool(ctx.tenantId);
    const svc = createAnnouncementsService(createAdminClient());
    const created = await svc.create(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(created, 201);
});
