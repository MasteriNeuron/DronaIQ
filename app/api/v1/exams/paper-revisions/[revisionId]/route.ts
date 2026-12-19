import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamQuestionBankService } from "@/lib/modules/exams/questionBank";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamQuestionBankService(createAdminClient() as unknown as LedgerDb);
const qp = (req: Request) => new URL(req.url).searchParams;
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ revisionId: string }>("exams:paper_generate", "core.exams", async ({ req, ctx, params }) => json(await svc().readPaper(who(ctx), params.revisionId, qp(req).get("set") ?? "A", qp(req).get("key") === "1"), 200));
