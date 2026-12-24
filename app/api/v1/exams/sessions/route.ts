import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamSchedulingService } from "@/lib/modules/exams/scheduling";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
const svc = () => createExamSchedulingService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute("exams:manage", "core.exams", async ({ req, ctx }) =>
  json(await svc().createSession(who(ctx), await readJson(req)), 201));
