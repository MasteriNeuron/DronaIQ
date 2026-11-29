import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createHomeworkService } from "@/lib/modules/homework/service";

export const GET = tenantRoute("homework:read", "core.homework", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const locale = url.searchParams.get("locale") === "hi" ? "hi" : "en";
    const svc = createHomeworkService(createAdminClient());
    const items = await svc.list(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      {
        academic_session_id: url.searchParams.get("academic_session_id") ?? undefined,
        section_id: url.searchParams.get("section_id") ?? undefined,
        subject_id: url.searchParams.get("subject_id") ?? undefined,
        status: url.searchParams.get("status") ?? undefined,
        locale,
      },
    );
    return json({ items });
});

export const POST = tenantRoute("homework:manage", "core.homework", async ({ req, ctx }) => {
    const svc = createHomeworkService(createAdminClient());
    const created = await svc.create(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(created, 201);
});
