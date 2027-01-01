import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamLedgerService, type LedgerDb } from "@/lib/modules/exams/ledger";

/** The append-only trail of a schedule's marks (entry, correction, verification, rejection), optionally for one student. */
export const GET = tenantRoute<{ scheduleId: string }>("exams:marks_read", "core.exams", async ({ req, ctx, params }) => {
  const student = new URL(req.url).searchParams.get("student_id");
  const svc = createExamLedgerService(createAdminClient() as unknown as LedgerDb);
  return json(await svc.marksTrail({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role, designation: ctx.designation }, params.scheduleId, student && /^[0-9a-f-]{36}$/i.test(student) ? student : null), 200);
});
