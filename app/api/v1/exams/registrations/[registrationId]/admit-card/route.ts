import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamRegistrationService } from "@/lib/modules/exams/registration";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertCampusScope } from "@/lib/modules/campus-scope";
const svc = () => createExamRegistrationService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ registrationId: string }>("exams:admit_card_manage", "core.exams", async ({ req, ctx, params }) => {
  await assertCampusScope(createAdminClient(), ctx, "exam_registration", params.registrationId);
  return json(await svc().generateAdmitCard(who(ctx), params.registrationId, await readJson(req).catch(() => ({}))), 200);
});
