import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";

export const GET = tenantRoute("exams:read", "core.exams", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const svc = createExamsService(createAdminClient());
    const items = await svc.listTerms(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      { academic_session_id: url.searchParams.get("academic_session_id") ?? undefined },
    );
    return json({ items });
});

export const POST = tenantRoute("exams:manage", "core.exams", async ({ req, ctx }) => {
    const svc = createExamsService(createAdminClient());
    const created = await svc.createTerm(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      await readJson(req),
    );
    return json(created, 201);
});
