import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamOperationsService } from "@/lib/modules/exams/operations";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertCampusScope } from "@/lib/modules/campus-scope";
const svc = () => createExamOperationsService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ candidateId: string }>("exams:supplementary_manage", "core.exams", async ({ req, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "exam_supplementary_candidate", params.candidateId);
  return json(await svc().withdrawSupplementary(who(ctx), params.candidateId, await readJson(req)), 200);
});
