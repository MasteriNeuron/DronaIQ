import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createExamRegistrationService } from "@/lib/modules/exams/registration";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { rowsInCampus } from "@/lib/modules/campus-scope";
const svc = () => createExamRegistrationService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const GET = tenantRoute<{ id: string }>("exams:admit_card_manage", "core.exams", async ({ ctx, params }) => {
  const rows = await svc().staleAdmitCards(who(ctx), params.id);
  return json(await rowsInCampus(createAdminClient(), ctx, rows as Array<{ student_id: string }>, "student_id"), 200);
});
