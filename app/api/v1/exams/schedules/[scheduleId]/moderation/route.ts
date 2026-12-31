import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamLedgerService, type LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamLedgerService(createAdminClient() as unknown as LedgerDb);

export const POST = tenantRoute<{ scheduleId: string }>("exams:moderate", "core.exams", async ({ req, ctx, params }) =>
  json(await svc().proposeModeration({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.scheduleId, await readJson(req)), 201));
