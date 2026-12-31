import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamLedgerService, type LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamLedgerService(createAdminClient() as unknown as LedgerDb);

export const POST = tenantRoute<{ scheduleId: string }>("exams:results_handoff", "core.exams", async ({ ctx, params }) =>
  json(await svc().requestHandoff({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.scheduleId), 201));
