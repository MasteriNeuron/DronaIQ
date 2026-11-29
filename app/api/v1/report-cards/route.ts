import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamsService } from "@/lib/modules/exams/service";

export const GET = tenantRoute("report_cards:read", "core.exams", async ({ req, ctx }) => {
    const url = new URL(req.url);
    const svc = createExamsService(createAdminClient());
    const items = await svc.listReportCards(
      { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
      {
        exam_term_id: url.searchParams.get("exam_term_id") ?? undefined,
        section_id: url.searchParams.get("section_id") ?? undefined,
        student_id: url.searchParams.get("student_id") ?? undefined,
      },
    );
    return json({ items });
});
