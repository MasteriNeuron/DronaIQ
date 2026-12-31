import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamSeatingService } from "@/lib/modules/exams/seating";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertStaffStudents } from "@/lib/modules/campus-scope";
const svc = () => createExamSeatingService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

const staffBody = async (req: Request, ctx: { tenantId: string; userId: string; role: string }) => {
  const body = await readJson(req);
  await assertStaffStudents(createAdminClient(), ctx, body);
  return body;
};
export const POST = tenantRoute<{ planId: string }>("exams:manage", "core.exams", async ({ req, ctx, params }) => json(await svc().overrideSeat(who(ctx), params.planId, await staffBody(req, ctx)), 200));
