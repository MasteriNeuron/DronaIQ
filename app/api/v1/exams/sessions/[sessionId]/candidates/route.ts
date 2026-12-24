import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamSchedulingService } from "@/lib/modules/exams/scheduling";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertStaffStudents } from "@/lib/modules/campus-scope";
const svc = () => createExamSchedulingService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

const staffBody = async (ctx: { tenantId: string; userId: string; role: string }, body: unknown) => {
  await assertStaffStudents(createAdminClient(), ctx, body);
  return body;
};
export const POST = tenantRoute<{ sessionId: string }>("exams:manage", "core.exams", async ({ req, ctx, params }) =>
  json(await svc().allocateCandidates(who(ctx), params.sessionId, await staffBody(ctx, await readJson(req).catch(() => ({})))), 200));
export const DELETE = tenantRoute<{ sessionId: string }>("exams:manage", "core.exams", async ({ req, ctx, params }) =>
  json(await svc().removeCandidate(who(ctx), params.sessionId, await staffBody(ctx, await readJson(req))), 200));
