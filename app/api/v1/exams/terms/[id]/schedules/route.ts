import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";

export const GET = tenantRoute<{ id: string }>("exams:read", "core.exams", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createExamsService(createAdminClient());
    const items = await svc.listSchedules(ctx.tenantId, id);
    return json({ items });
});

export const POST = tenantRoute<{ id: string }>("exams:manage", "core.exams", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createExamsService(createAdminClient());
    const created = await svc.createSchedule(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      await readJson(req),
    );
    return json(created, 201);
});
