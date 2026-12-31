import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamQuestionBankService } from "@/lib/modules/exams/questionBank";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamQuestionBankService(createAdminClient() as unknown as LedgerDb);
const qp = (req: Request) => new URL(req.url).searchParams;
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute("exams:question_bank_manage", "core.exams", async ({ req, ctx }) => json(await svc().createQuestion(who(ctx), await readJson(req)), 200));
export const GET = tenantRoute("exams:question_bank_read", "core.exams", async ({ req, ctx }) => {
  const p = qp(req); const filters: Record<string, string> = {};
  for (const k of ["subject_id", "class_id", "topic_id", "status", "question_type", "difficulty", "tag", "text"]) { const v = p.get(k); if (v) filters[k] = v; }
  return json(await svc().search(who(ctx), filters, Math.min(Number(p.get("limit") ?? 50) || 50, 200), Math.max(Number(p.get("offset") ?? 0) || 0, 0)), 200);
});
