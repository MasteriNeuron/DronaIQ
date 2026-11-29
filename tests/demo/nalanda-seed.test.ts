import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "../db/harness";
import { pgliteRpc } from "../db/rpcAdapter";
import { addDays, buildDemoPlan, DEMO_SLUG, DEMO_USERS, demoId, isoWeekday, lastSchoolDays, leaveClusterDate } from "@/lib/demo/nalanda";
import { runDemoSeed } from "@/lib/demo/runSeed";
import { selectPublicHolidays, selectPublicNotices, type AnnouncementRow, type CalendarRow } from "@/lib/public-site/data";

const NOW = new Date();
import { pgAuth, pgSeedDb, q } from "./pgSeed";

describe("demo plan (pure)", () => {
  const plan = buildDemoPlan(new Date("2026-12-07T06:00:00Z"), demoId("principal"));

  it("has the school's people and structure", () => {
    expect(plan.people.students).toHaveLength(15);
    expect(plan.academics.sections.map((s) => s.name).sort()).toEqual(["A", "A", "B"]);
    expect(plan.people.studentGuardians.filter((g) => g.guardian_id === demoId("guardian:Rakesh Sharma"))).toHaveLength(2);
    expect(plan.people.enrollments.filter((e) => e.section_id === demoId("section:8A"))).toHaveLength(8);
    expect(plan.people.teacherAssignments.filter((t) => t.staff_id === demoId("staff:0")).map((t) => t.section_id).sort()).toEqual([demoId("section:8A"), demoId("section:9A")].sort());
    expect(DEMO_USERS.map((u) => u.email)).toEqual(["principal@nalanda-demo.dronaiq.in", "teacher@nalanda-demo.dronaiq.in", "parent@nalanda-demo.dronaiq.in", "student@nalanda-demo.dronaiq.in"]);
  });

  it("covers ten school days of attendance, none on a Sunday", () => {
    const days = lastSchoolDays("2026-12-07", 10);
    expect(days).toHaveLength(10);
    expect(days.every((d) => isoWeekday(d) !== 7)).toBe(true);
    expect(plan.school.attendanceSessions).toHaveLength(30);
    expect(plan.school.attendanceRecords).toHaveLength(10 * 15);
  });

  it("is deterministic: the same school day gives the same ids, and ids are valid UUIDs", () => {
    const again = buildDemoPlan(new Date("2026-12-07T09:00:00Z"), demoId("principal"));
    expect(again.people.students.map((s) => s.id)).toEqual(plan.people.students.map((s) => s.id));
    expect(again.school.attendanceSessions.map((s) => s.id)).toEqual(plan.school.attendanceSessions.map((s) => s.id));
    for (const s of plan.people.students) expect(s.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("sets up what each ops scanner should notice", () => {
    expect(plan.ops.items.filter((i) => Number(i.current_qty) <= Number(i.reorder_level))).toHaveLength(2);
    expect(plan.ops.loans.filter((l) => l.status === "issued" && String(l.due_on) < addDays(plan.today, -3))).toHaveLength(2);
    expect(plan.ops.assets.length).toBeGreaterThan(0);
    expect(plan.ops.maintenance[0]).toMatchObject({ status: "open" });
    expect(plan.ops.visitors.filter((v) => v.status === "checked_in" && !v.checked_out_at)).toHaveLength(1);
    expect(plan.ops.leaves.filter((l) => l.status === "approved")).toHaveLength(3);
    expect(plan.leaveDate > plan.today && isoWeekday(plan.leaveDate) !== 7).toBe(true);
    expect(leaveClusterDate("2026-12-05")).toBe("2026-12-08");   // Saturday: the next school day is Tuesday, three days on
    expect(plan.ops.infirmary.filter((v) => String(v.visited_at) > addDays(plan.today, -7))).toHaveLength(6);
  });

  it("keeps money in whole paise and the books tidy", () => {
    for (const inv of plan.fees.invoices) { expect(Number.isInteger(inv.gross_paise)).toBe(true); expect(Number(inv.paid_paise)).toBeLessThanOrEqual(Number(inv.gross_paise)); }
    for (const p of plan.fees.payments) expect(Number.isInteger(p.amount_paise)).toBe(true);
    for (const s of plan.fees.structures) expect((s.components as Array<{ amount_paise: number }>).reduce((n, c) => n + c.amount_paise, 0)).toBe(s.total_paise);
    expect(plan.fees.invoices.some((i) => i.status === "paid")).toBe(true);
    expect(plan.fees.invoices.some((i) => i.status === "open" && String(i.due_date) < plan.today)).toBe(true);
  });

  it("publishes exactly what the public may read, and never the draft or the members' notices", () => {
    const rows = plan.school.announcements as unknown as AnnouncementRow[];
    expect(rows.filter((r) => r.status === "published")).toHaveLength(4);
    expect(rows.filter((r) => r.status === "draft")).toHaveLength(1);
    const pub = selectPublicNotices(rows, new Date("2026-12-07T06:00:00Z"), 10);
    expect(pub.map((n) => n.title).sort()).toEqual(["Admissions open for the next academic session", "Winter timings from 1 December"]);
    expect(JSON.stringify(pub)).not.toMatch(/Draft|substitution|parent-teacher/i);
    const hol = selectPublicHolidays(plan.school.calendar as unknown as CalendarRow[], plan.today);
    expect(hol.map((h) => h.title)).toEqual(["Christmas Day", "Republic Day"]);
    expect(hol.every((h) => h.startsOn >= plan.today)).toBe(true);
  });

  it("uses one verified grade range and fixed season-accurate 2026-27 holiday dates", () => {
    const publicSite = plan.brandConfig.public_site as {
      description: string;
      gradesOffered: string;
      academics: { gradeBands: string[] };
    };
    expect(publicSite.gradesOffered).toBe("Nursery to Class 9");
    expect(publicSite.description).toContain("Nursery to Class 9");
    expect(publicSite.description).not.toContain("Class 12");
    expect(publicSite.academics.gradeBands).toEqual([
      "Foundation (Nursery to Class 2)",
      "Primary (Classes 3 to 5)",
      "Middle (Classes 6 to 8)",
      "Secondary (Class 9)",
    ]);

    const dates = plan.school.calendar.map((event) => [
      String(event.title),
      String(event.starts_on),
      String(event.ends_on),
    ]);
    expect(dates).toEqual([
      ["Diwali Break", "2026-11-08", "2026-11-12"],
      ["Guru Nanak Jayanti", "2026-11-24", "2026-11-24"],
      ["Christmas Day", "2026-12-25", "2026-12-25"],
      ["Republic Day", "2027-01-26", "2027-01-26"],
    ]);
  });

  it("has four knowledge documents across all three audiences", () => {
    expect(plan.knowledge).toHaveLength(4);
    expect(new Set(plan.knowledge.map((k) => k.doc.audience))).toEqual(new Set(["public", "students_parents", "staff_only"]));
    for (const k of plan.knowledge) { expect(k.chunks.length).toBeGreaterThan(0); expect(k.chunks.every((c) => c.audience === k.doc.audience)).toBe(true); }
  });
});

describe("seeding a real schema", () => {
  let db: PGlite; let first: Awaited<ReturnType<typeof runDemoSeed>>;
  const TABLES = ["students", "guardians", "student_guardians", "student_enrollments", "timetable_slots", "attendance_sessions", "student_attendance_records", "homework_assignments", "exam_marks", "report_cards", "student_invoices", "fee_payments",
    "fee_payment_allocations", "staff_leave_requests", "inventory_items", "inventory_transactions", "library_loans", "fixed_assets", "asset_maintenance_logs", "gate_visitors", "student_gate_passes", "infirmary_visits", "school_announcements", "school_calendar_events", "school_knowledge_docs", "school_knowledge_chunks", "tenant_memberships", "tenant_entitlements"];
  const snapshot = async (tenantId: string) => Object.fromEntries(await Promise.all(TABLES.map(async (t) => [t, (await q<{ n: number }>(db, `select count(*)::int n from public.${t} where tenant_id=$1`, [tenantId]))[0]!.n])));

  beforeAll(async () => {
    db = await createDb();
    first = await runDemoSeed({ db: pgSeedDb(db), auth: pgAuth(db), now: NOW, runOpsScan: true });
  }, 300_000);

  it("creates the demo school, its four users and their roles", async () => {
    const t = (await q(db, `select slug, name, board, city, state, status, brand_config from public.tenants where slug=$1`, [DEMO_SLUG]))[0]!;
    expect(t).toMatchObject({ slug: "nalanda-demo", name: "Nalanda Public Academy (Demo)", board: "CBSE", city: "Lucknow", state: "Uttar Pradesh", status: "active" });
    expect((t.brand_config as { demo: boolean }).demo).toBe(true);
    const m = await q<{ role: string }>(db, `select role::text from public.tenant_memberships where tenant_id=$1 order by role`, [first.tenantId]);
    expect(m.map((x) => x.role)).toEqual(["parent", "principal", "student", "teacher"]);
    expect((await q(db, `select 1 from public.academic_sessions where tenant_id=$1 and name='2026-27' and is_active`, [first.tenantId]))).toHaveLength(1);
  });

  it("links the parent to both children, the student to Aarav and the teacher to 8-A and 9-A", async () => {
    const kids = await q<{ full_name: string; sec: string }>(db, `select s.full_name, sec.name || ' ' || c.name sec from public.guardians g join public.student_guardians sg on sg.guardian_id=g.id join public.students s on s.id=sg.student_id
      join public.student_enrollments e on e.student_id=s.id join public.sections sec on sec.id=e.section_id join public.classes c on c.id=sec.class_id where g.user_id=$1 order by s.full_name`, [first.users.find((u) => u.key === "parent")!.id]);
    expect(kids.map((k) => k.full_name)).toEqual(["Aarav Sharma", "Diya Sharma"]);
    expect((await q(db, `select full_name from public.students where user_id=$1`, [first.users.find((u) => u.key === "student")!.id]))[0]).toEqual({ full_name: "Aarav Sharma" });
    const sec = await q<{ name: string; cn: string }>(db, `select sec.name, c.name cn from public.staff_profiles sp join public.teacher_assignments ta on ta.staff_id=sp.id join public.sections sec on sec.id=ta.section_id join public.classes c on c.id=sec.class_id where sp.user_id=$1 order by c.name`, [first.users.find((u) => u.key === "teacher")!.id]);
    expect(sec.map((s) => `${s.cn} ${s.name}`)).toEqual(["Class 8 A", "Class 9 A"]);
    expect((await q(db, `select 1 from public.students where tenant_id=$1`, [first.tenantId]))).toHaveLength(15);
  });

  it("has cited knowledge in all three audiences and only public notices on the public site", async () => {
    const docs = await q<{ audience: string }>(db, `select audience from public.school_knowledge_docs where tenant_id=$1 and status='active'`, [first.tenantId]);
    expect(new Set(docs.map((d) => d.audience))).toEqual(new Set(["public", "students_parents", "staff_only"]));
    const rows = await q<AnnouncementRow>(db, `select id, title, body, category, status, audience_roles, publish_at::text publish_at, expires_at::text expires_at from public.school_announcements where tenant_id=$1`, [first.tenantId]);
    expect(rows).toHaveLength(5);
    expect(selectPublicNotices(rows, new Date()).map((n) => n.title).sort()).toEqual(["Admissions open for the next academic session", "Winter timings from 1 December"]);
    const cal = await q<CalendarRow>(db, `select id, title, event_type, starts_on::text starts_on, ends_on::text ends_on, is_school_closed, audience from public.school_calendar_events where tenant_id=$1`, [first.tenantId]);
    expect(selectPublicHolidays(cal, "2026-10-01")).toHaveLength(4);
  });

  it("answers from the seeded documents through the assistant's retrieval, per audience", async () => {
    const { createAiOrchestratorService } = await import("@/lib/modules/ai-orchestrator/service");
    const svc = createAiOrchestratorService(pgliteRpc(db) as never, { deps: { leave: { listRequests: async () => [] }, inventory: { listLowStock: async () => [] }, gate: { listActiveVisitors: async () => [] }, library: { listLoans: async () => [] }, timetable: { suggestSubstitutions: async () => [] } } as never });
    const ask = async (user: string, prompt: string, key: string) => svc.orchestrator.orchestrate(await svc.context({ tenantId: first.tenantId, userId: first.users.find((u) => u.key === user)!.id }), { prompt, idempotency_key: key });
    const parent = await ask("parent", "When is the term 2 fee due and what is the late fee?", "demo-eval-parent-0001");
    expect(parent.grounded).toBe(true);
    expect(parent.citations.some((c) => c.title === "Fee and Transport Policy")).toBe(true);
    const teacher = await ask("teacher", "How many casual leave days can staff take?", "demo-eval-teacher-0001");
    expect(teacher.citations.some((c) => c.title === "Staff Leave SOP")).toBe(true);
    const leak = await ask("parent", "How many casual leave days can staff take?", "demo-eval-parent-0002");
    expect(leak.citations.some((c) => c.title === "Staff Leave SOP")).toBe(false);
  });

  it("gives every operational scanner something real, with a live score", async () => {
    expect(first.opsScan).not.toBeNull();
    expect(["healthy", "attention", "at_risk"]).toContain(first.opsScan!.state);
    expect(first.opsScan!.score).not.toBeNull();
    const keys = (await q<{ dedupe_key: string }>(db, `select dedupe_key from public.ops_alerts where tenant_id=$1`, [first.tenantId])).map((a) => a.dedupe_key);
    for (const prefix of ["staffing.leave_cluster", "inventory.low_stock", "library.overdue_loans", "assets.maintenance_open", "gate.visitors_after_closing", "welfare.visit_volume"]) expect(keys.some((k) => k.startsWith(prefix)), prefix).toBe(true);
    expect(keys.some((k) => k.startsWith("data_quality"))).toBe(false);
    expect((await q(db, `select 1 from public.ops_health_snapshots where tenant_id=$1`, [first.tenantId]))).toHaveLength(1);
    const text = JSON.stringify(await q(db, `select title, summary, evidence_json from public.ops_alerts where tenant_id=$1`, [first.tenantId]));
    for (const leak of ["Suresh Awasthi", "Kabir", "Ishita", "9415000"]) expect(text, leak).not.toContain(leak);
  });

  it("has fees in whole paise, some paid and some pending, and books that balance", async () => {
    const s = (await q<{ paid: number; open: number; bad: number }>(db, `select count(*) filter (where status='paid')::int paid, count(*) filter (where status in ('open','partial'))::int open, count(*) filter (where gross_paise <= 0)::int bad from public.student_invoices where tenant_id=$1`, [first.tenantId]))[0]!;
    expect(s.paid).toBeGreaterThan(0); expect(s.open).toBeGreaterThan(0); expect(s.bad).toBe(0);
    expect((await q(db, `select 1 from public.journal_entries where tenant_id=$1`, [first.tenantId])).length).toBeGreaterThan(0);
    expect((await q(db, `select 1 from public.purchase_orders where tenant_id=$1`, [first.tenantId])).length).toBe(1);
    expect((await q(db, `select 1 from public.budget_lines where tenant_id=$1`, [first.tenantId])).length).toBe(1);
  });

  it("is idempotent: a second run adds nothing and keeps the same school", async () => {
    const before = await snapshot(first.tenantId);
    const extra = await q<{ n: number }>(db, `select (select count(*)::int from public.journal_entries where tenant_id=$1) j, (select count(*)::int from public.vendors where tenant_id=$1) v, (select count(*)::int from public.purchase_orders where tenant_id=$1) p, (select count(*)::int from public.budgets where tenant_id=$1) b, (select count(*)::int from public.auth_users_placeholder) a`.replace(", (select count(*)::int from public.auth_users_placeholder) a", ""), [first.tenantId]);
    const again = await runDemoSeed({ db: pgSeedDb(db), auth: pgAuth(db), now: NOW, runOpsScan: true });
    expect(again.tenantId).toBe(first.tenantId);
    expect(again.users.every((u) => !u.created)).toBe(true);
    expect(await snapshot(first.tenantId)).toEqual(before);
    expect(await q(db, `select (select count(*)::int from public.journal_entries where tenant_id=$1) j, (select count(*)::int from public.vendors where tenant_id=$1) v, (select count(*)::int from public.purchase_orders where tenant_id=$1) p, (select count(*)::int from public.budgets where tenant_id=$1) b`, [first.tenantId])).toEqual(extra);
    expect((await q<{ n: number }>(db, `select count(*)::int n from public.tenants where slug=$1`, [DEMO_SLUG]))[0]!.n).toBe(1);
    expect((await q<{ n: number }>(db, `select count(*)::int n from public.ops_alerts where tenant_id=$1 and status in ('open','acknowledged')`, [first.tenantId]))[0]!.n).toBeGreaterThan(0);
    const dup = await q(db, `select dedupe_key from public.ops_alerts where tenant_id=$1 and status in ('open','acknowledged') group by dedupe_key having count(*) > 1`, [first.tenantId]);
    expect(dup).toEqual([]);
  }, 300_000);

  it("refuses to touch a school with the demo slug that is not marked as a demo", async () => {
    const other = await createDb();
    await other.query(`insert into public.tenants (slug, board, name, brand_config) values ('nalanda-demo', 'CBSE', 'Real School', '{}')`);
    await expect(runDemoSeed({ db: pgSeedDb(other), auth: pgAuth(other), now: NOW })).rejects.toThrow(/not marked as a demo/);
    expect((await q(other, `select name from public.tenants where slug='nalanda-demo'`))[0]).toEqual({ name: "Real School" });
  }, 300_000);
});
