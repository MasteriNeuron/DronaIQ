import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";

export const GET = tenantRoute<{ id: string }>("report_cards:read", "core.exams", async ({ ctx, params }) => {
    const { id } = params;
    const svc = createExamsService(createAdminClient());
    const card = await svc.getReportCard(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
    );
    return json(card);
});
