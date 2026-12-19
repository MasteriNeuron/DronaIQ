import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamOperationsService } from "@/lib/modules/exams/operations";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamOperationsService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ policyId: string }>("exams:supplementary_approve", "core.exams", async ({ ctx, params }) => json(await svc().activateSupplementaryPolicy(who(ctx), params.policyId), 200));
