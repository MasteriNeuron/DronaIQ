import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";

/** The sections this person can make form links for, with readable labels ("Class 12 C"). */
export const GET = tenantRoute(["student_intake:verify", "admissions:enroll"], "core.sis", async ({ ctx, svc }) => {
  const mine = await svc.intake.sectionsICanHandle(ctx);
  const db = createAdminClient();
  let q = db.from("sections").select("id, name, class_id").eq("tenant_id", ctx.tenantId).limit(500);
  if (mine !== "all") { if (!mine.length) return json({ items: [] }); q = q.in("id", mine); }
  const [{ data: secs }, { data: cls }] = await Promise.all([q, db.from("classes").select("id, name, sort_order").eq("tenant_id", ctx.tenantId)]);
  const c = new Map((cls ?? []).map((x) => [x.id as string, x]));
  const items = (secs ?? []).map((s) => ({ id: s.id as string, label: `${c.get(s.class_id as string)?.name ?? "Class"} ${s.name}`, order: Number(c.get(s.class_id as string)?.sort_order ?? 0) }))
    .sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, undefined, { numeric: true })).map(({ id, label }) => ({ id, label }));
  return json({ items });
});
