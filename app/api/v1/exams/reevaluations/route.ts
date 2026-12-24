import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamOperationsService } from "@/lib/modules/exams/operations";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertCampusScope } from "@/lib/modules/campus-scope";
const svc = () => createExamOperationsService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute("exams:read", "core.exams", async ({ req, ctx }) => {
  const body = await readJson(req);
  await assertCampusScope(createAdminClient(), ctx, "student", (body as { student_id?: unknown } | null)?.student_id);
  return json(await svc().requestReevaluation(who(ctx), body), 200);
});
