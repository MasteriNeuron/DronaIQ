import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamQuestionBankService } from "@/lib/modules/exams/questionBank";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamQuestionBankService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ revisionId: string }>("exams:paper_approve", "core.exams", async ({ req, ctx, params }) => json(await svc().publishPaper(who(ctx), params.revisionId, await readJson(req).catch(() => ({}))), 200));
