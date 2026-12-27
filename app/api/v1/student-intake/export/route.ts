import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { intakeCsv } from "@/lib/student-intake/csv";
import type { IntakeData } from "@/lib/student-intake/schema";
import { istToday } from "@/lib/admin/format";

const STATUSES = new Set(["submitted", "verified", "approved", "rejected"]);

/** The forms this person may see, as a spreadsheet (opens in Excel) for checking offline. */
export const GET = tenantRoute(["student_intake:verify", "admissions:enroll"], "core.sis", async ({ url, ctx, svc }) => {
  const status = url.searchParams.get("status");
  const rows = await svc.intake.list(ctx, { status: status && STATUSES.has(status) ? status : undefined });
  const db = createAdminClient();
  const [{ data: secs }, { data: cls }] = await Promise.all([db.from("sections").select("id, name, class_id").eq("tenant_id", ctx.tenantId), db.from("classes").select("id, name").eq("tenant_id", ctx.tenantId)]);
  const c = new Map((cls ?? []).map((x) => [x.id as string, x.name as string]));
  const label = new Map((secs ?? []).map((s) => [s.id as string, `${c.get(s.class_id as string) ?? ""} ${s.name}`.trim()]));
  const csv = intakeCsv(rows.map((r) => ({ section: label.get(r.section_id as string) ?? "", status: String(r.status), submitted: String(r.created_at), data: r.data as IntakeData })));
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="student-details-${istToday()}.csv"`, "Cache-Control": "no-store" } });
});
