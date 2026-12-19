import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamSchedulingService } from "@/lib/modules/exams/scheduling";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamSchedulingService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ sessionId: string }>("exams:manage", "core.exams", async ({ ctx, params }) =>
  json(await svc().checkConflicts(who(ctx), params.sessionId), 200));
