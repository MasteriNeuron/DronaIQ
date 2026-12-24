import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";
import { assertStaffStudents } from "@/lib/modules/campus-scope";

export const GET = tenantRoute<{ scheduleId: string }>("exams:marks_read", "core.exams", async ({ ctx, params }) => {
    const { scheduleId } = params;
    const svc = createExamsService(createAdminClient());
    const items = await svc.getMarks(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      scheduleId,
    );
    return json({ items });
});

export const POST = tenantRoute<{ scheduleId: string }>("exams:marks_enter", "core.exams", async ({ req, ctx, params }) => {
    const { scheduleId } = params;
    const svc = createExamsService(createAdminClient());
    const body = await readJson(req);
    await assertStaffStudents(createAdminClient(), ctx, body);
    const result = await svc.enterMarks(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      scheduleId,
      body,
    );
    return json({ items: result }, 201);
});
