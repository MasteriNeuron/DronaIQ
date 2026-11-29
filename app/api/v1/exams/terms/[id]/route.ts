import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";

export const PATCH = tenantRoute<{ id: string }>("exams:manage", "core.exams", async ({ req, ctx, params }) => {
    const { id } = params;
    const svc = createExamsService(createAdminClient());
    const updated = await svc.updateTerm(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
      await readJson(req),
    );
    return json(updated);
});
