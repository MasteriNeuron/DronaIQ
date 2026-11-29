import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";

export const POST = tenantRoute<{ id: string }>("exams:publish", "core.exams", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createExamsService(createAdminClient());
    const result = await svc.publishReportCards(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      await readJson(req),
    );
    return json(result, 201);
});
