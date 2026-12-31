import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamRegistrationService } from "@/lib/modules/exams/registration";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertCampusScope } from "@/lib/modules/campus-scope";
const svc = () => createExamRegistrationService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ id: string }>("exams:registration_manage", "core.exams", async ({ req, ctx, params }) => {
  const body = await readJson(req);
  await assertCampusScope(createAdminClient(), ctx, "student", (body as { student_id?: unknown } | null)?.student_id);
  return json(await svc().register(who(ctx), params.id, body), 200);
});
