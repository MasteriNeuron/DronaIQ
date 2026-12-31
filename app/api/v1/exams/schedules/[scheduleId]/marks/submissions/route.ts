import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamLedgerService, type LedgerDb } from "@/lib/modules/exams/ledger";
import { assertStaffStudents } from "@/lib/modules/campus-scope";
const svc = () => createExamLedgerService(createAdminClient() as unknown as LedgerDb);

const staffBody = async (req: Request, ctx: { tenantId: string; userId: string; role: string }) => {
  const body = await readJson(req);
  await assertStaffStudents(createAdminClient(), ctx, body);
  return body;
};
export const POST = tenantRoute<{ scheduleId: string }>("exams:marks_enter", "core.exams", async ({ req, ctx, params }) =>
  json(await svc().submitMarks({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, params.scheduleId, req.headers.get("idempotency-key"), await staffBody(req, ctx)), 200));
