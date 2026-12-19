import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { getUnifiedReportCard } from "@/lib/modules/results/legacy-bridge";

export const GET = tenantRoute<{ id: string }>("report_cards:read", "core.exams", async ({ ctx, params }) => {
    const { id } = params;
    const card = await getUnifiedReportCard(
      createAdminClient(),
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      id,
    );
    return json(card);
});
