import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamOperationsService } from "@/lib/modules/exams/operations";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertStaffStudents } from "@/lib/modules/campus-scope";
const svc = () => createExamOperationsService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

const staffBody = async (req: Request, ctx: { tenantId: string; userId: string; role: string }) => {
  const body = await readJson(req);
  await assertStaffStudents(createAdminClient(), ctx, body);
  return body;
};
export const POST = tenantRoute<{ policyId: string }>("exams:supplementary_manage", "core.exams", async ({ req, ctx, params }) => json(await svc().registerSupplementary(who(ctx), params.policyId, await staffBody(req, ctx)), 200));
