import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamOperationsService } from "@/lib/modules/exams/operations";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertCampusScope } from "@/lib/modules/campus-scope";
const svc = () => createExamOperationsService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ evaluationId: string }>("exams:marks_exception", "core.exams", async ({ req, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "exam_rubric_evaluation", params.evaluationId);
  return json(await svc().applyRubric(who(ctx), params.evaluationId, await readJson(req)), 200);
});
