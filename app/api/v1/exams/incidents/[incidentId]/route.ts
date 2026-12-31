import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamOperationsService } from "@/lib/modules/exams/operations";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertCampusScope } from "@/lib/modules/campus-scope";
const svc = () => createExamOperationsService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ incidentId: string }>("exams:invigilation_manage", "core.exams", async ({ req, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "exam_incident", params.incidentId);
  return json(await svc().updateIncident(who(ctx), params.incidentId, await readJson(req)), 200);
});
