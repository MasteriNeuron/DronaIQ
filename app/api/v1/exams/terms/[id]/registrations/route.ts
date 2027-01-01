import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import { createExamRegistrationService } from "@/lib/modules/exams/registration";
import type { LedgerDb } from "@/lib/modules/exams/ledger";
import { assertCampusScope, rowsInCampus } from "@/lib/modules/campus-scope";
const svc = () => createExamRegistrationService(createAdminClient() as unknown as LedgerDb);
const who = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });

export const POST = tenantRoute<{ id: string }>("exams:registration_manage", "core.exams", async ({ req, ctx, params }) => {
  const body = await readJson(req);
  await assertCampusScope(createAdminClient(), ctx, "student", (body as { student_id?: unknown } | null)?.student_id);
  return json(await svc().register(who(ctx), params.id, body), 200);
});

/** Registrations of one examination term, with the student's name, so a screen can show who is registered, eligible and confirmed. */
export const GET = tenantRoute<{ id: string }>("exams:registration_manage", "core.exams", async ({ ctx, params }) => {
  const db = createAdminClient();
  const { data, error } = await db
    .from("exam_candidate_registrations")
    .select("id, student_id, roll_number, status, eligibility_status")
    .eq("tenant_id", ctx.tenantId)
    .eq("exam_term_id", params.id)
    .order("roll_number", { ascending: true })
    .limit(2000);
  if (error) throw error;
  const rows = await rowsInCampus(db, ctx, (data ?? []) as { id: string; student_id: string; roll_number: string | null; status: string; eligibility_status: string }[], "student_id");
  const ids = rows.map((r) => r.student_id);
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { data: studs } = await db.from("students").select("id, full_name").eq("tenant_id", ctx.tenantId).in("id", ids);
    for (const x of (studs ?? []) as { id: string; full_name: string }[]) names.set(x.id, x.full_name);
  }
  return json({ items: rows.map((r) => ({ ...r, student_name: names.get(r.student_id) ?? null })) }, 200);
});
