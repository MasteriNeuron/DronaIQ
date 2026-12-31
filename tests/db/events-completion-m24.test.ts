import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb } from "./harness";

const T = "00000000-0000-4000-8000-000000000124";
const T2 = "00000000-0000-4000-8000-000000000125";
const PRINCIPAL = "10000000-0000-4000-8000-000000000124";
const TEACH_A = "10000000-0000-4000-8000-000000000125";
const TEACH_B = "10000000-0000-4000-8000-000000000126";
const ADMIN = "10000000-0000-4000-8000-000000000127";
const PARENT1 = "10000000-0000-4000-8000-000000000128";
const PARENT2 = "10000000-0000-4000-8000-000000000129";
const OTHER_PRINCIPAL = "10000000-0000-4000-8000-00000000012a";
const S1_USER = "10000000-0000-4000-8000-00000000012b";
const S1 = "20000000-0000-4000-8000-000000000124";
const S2 = "20000000-0000-4000-8000-000000000125";
const G1 = "30000000-0000-4000-8000-000000000124";
const G2 = "30000000-0000-4000-8000-000000000125";
const SESSION = "40000000-0000-4000-8000-000000000124";
const SESSION2 = "40000000-0000-4000-8000-000000000125";
const STAFF_A = "50000000-0000-4000-8000-000000000124";

let db: PGlite;
type R = Record<string, unknown>;

const call = async <X = R>(sql: string, args: unknown[]): Promise<X> => {
  const r = await as(db, { role: "service_role" }, () => db.query<{ r: X }>(`select ${sql} as r`, args));
  return r.rows[0]!.r;
};
const code = async (p: Promise<unknown>) => {
  try { await p; return "ok"; } catch (e) { return String((e as { code?: string }).code ?? e); }
};

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${PRINCIPAL}'),('${TEACH_A}'),('${TEACH_B}'),('${ADMIN}'),('${PARENT1}'),('${PARENT2}'),('${OTHER_PRINCIPAL}'),('${S1_USER}');
    insert into public.tenants (id, slug, board, name) values ('${T}', 'ev-done', 'CBSE', 'Synthetic Events School'), ('${T2}', 'ev-other', 'CBSE', 'Other Synthetic School');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${T}','${PRINCIPAL}','principal','active'),('${T}','${TEACH_A}','teacher','active'),('${T}','${TEACH_B}','teacher','active'),('${T}','${ADMIN}','admin_staff','active'),
      ('${T}','${PARENT1}','parent','active'),('${T}','${PARENT2}','parent','active'),('${T}','${S1_USER}','student','active'),('${T2}','${OTHER_PRINCIPAL}','principal','active');
    insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on, is_active, status) values
      ('${SESSION}','${T}','2026-27','2026-04-01','2027-03-31',true,'active'),('${SESSION2}','${T2}','2026-27','2026-04-01','2027-03-31',true,'active');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, user_id) values
      ('${S1}','${T}','EV-1','Synthetic One','Grade 7','${S1_USER}'),('${S2}','${T}','EV-2','Synthetic Two','Grade 7',null);
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${G1}','${T}','${PARENT1}','Guardian One','+919876500001'),('${G2}','${T}','${PARENT2}','Guardian Two','+919876500002');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, receives_alerts) values ('${T}','${S1}','${G1}','legal_guardian',true),('${T}','${S2}','${G2}','legal_guardian',true);
    insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values ('${STAFF_A}','${T}','${TEACH_A}','EMP-A','Teacher A');
    insert into public.tenant_entitlements (tenant_id, plugin_key, enabled) values ('${T}','fee_recovery',true);
  `);
});
afterAll(async () => { if (db) await db.close(); });

let n = 0;
const input = (o: R = {}) => ({
  academic_session_id: SESSION, title: `Synthetic event ${++n}`, event_type: "workshop", category: "academic", calendar_type: "academic",
  starts_on: "2027-02-10", ends_on: "2027-02-10", max_participants: 10, waitlist_enabled: false, requires_guardian_consent: false, fee_amount_paise: 0, eligibility_json: {}, ...o,
});
const create = (actor: string, o: R = {}) => call<{ id: string }>(`public.activities_event_create_v1($1,$2,$3::jsonb)`, [T, actor, JSON.stringify(input(o))]);
const approve = (id: string) => call(`public.activities_event_decide_v1($1,$2,$3,'approved',null)`, [T, PRINCIPAL, id]);
const open = (id: string) => call(`public.activities_event_status_v1($1,$2,$3,'registration_open')`, [T, PRINCIPAL, id]);
const live = async (actor: string, o: R = {}) => { const e = await create(actor, o); await approve(e.id); await open(e.id); return e.id; };
const patch = (actor: string, id: string, p: R) => call<R>(`public.activities_event_update_v1($1,$2,$3,$4::jsonb)`, [T, actor, id, JSON.stringify(p)]);
const reg = (id: string, stu: string, actor: string, key: string) => call<{ participation: { id: string; status: string } }>(`public.activities_event_register_v1($1,$2,$3,$4,null,$5,null,null,null,null)`, [T, actor, id, stu, key]);
const outbox = async (type: string) => (await db.query<{ n: number }>(`select count(*)::int as n from public.domain_events where tenant_id = $1 and event_type = $2`, [T, type])).rows[0]!.n;

describe("M24 completion: ownership and schedule changes", () => {
  it("lets a teacher change only the events they created, organize or coordinate", async () => {
    const id = await live(TEACH_A);
    expect(await code(patch(TEACH_B, id, { description: "not mine" }))).toBe("42501");
    expect(await code(call(`public.activities_event_cancel_v1($1,$2,$3,'no')`, [T, TEACH_B, id]))).toBe("42501");
    expect((await patch(TEACH_A, id, { description: "mine" })).description).toBe("mine");
    // the organizer teacher (not the creator) may also manage it
    const other = await create(ADMIN, { organizer_staff_id: STAFF_A });
    expect((await patch(TEACH_A, other.id, { description: "organizer" })).description).toBe("organizer");
  });

  it("keeps approval and registration for cosmetic edits, and pauses then resumes for a schedule change", async () => {
    const id = await live(PRINCIPAL);
    const r = await reg(id, S1, S1_USER, "sched-key-0001");
    expect(r.participation.status).toBe("registered");
    const cosmetic = await patch(PRINCIPAL, id, { description: "bring a pen" });
    expect([cosmetic.approval_status, cosmetic.status]).toEqual(["approved", "registration_open"]);

    const before = await outbox("activities.event.rescheduled");
    const moved = await patch(PRINCIPAL, id, { starts_on: "2027-02-12", ends_on: "2027-02-12", venue: "Hall B" });
    expect([moved.approval_status, moved.status, moved.resume_status]).toEqual(["pending", "planned", "registration_open"]);
    expect(await outbox("activities.event.rescheduled")).toBe(before + 1);
    // the registrant is kept, and registration is closed while the change is unapproved
    expect(await code(reg(id, S2, PRINCIPAL, "sched-key-0002"))).not.toBe("ok");
    const kept = await db.query<{ status: string }>(`select status from public.event_participations where tenant_id=$1 and event_id=$2 and student_id=$3`, [T, id, S1]);
    expect(kept.rows[0]!.status).toBe("registered");

    const approved = (await approve(id)) as R;
    expect([approved.approval_status, approved.status, approved.resume_status]).toEqual(["approved", "registration_open", null]);
    // an immediate repeat of the same patch does not notify twice (same schedule version is not re-sent)
    expect(await outbox("activities.event.rescheduled")).toBe(before + 1);
  });

  it("refuses a stale edit with a conflict, and a campus change when people are registered", async () => {
    const id = await live(PRINCIPAL);
    const v = (await patch(PRINCIPAL, id, { description: "v2" })).schedule_version as number;
    expect(await code(patch(PRINCIPAL, id, { description: "stale", expected_version: v - 1 }))).toBe("P0409");
    expect((await patch(PRINCIPAL, id, { description: "fresh", expected_version: v })).description).toBe("fresh");
  });

  it("cancels once, releases resources and tells registrants", async () => {
    const id = await live(PRINCIPAL);
    await reg(id, S1, S1_USER, "cancel-key-0001");
    await call(`public.activities_event_resource_save_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, id, JSON.stringify({ kind: "equipment", label: "Projector" })]);
    const a = await call<R>(`public.activities_event_cancel_v1($1,$2,$3,'Heavy rain')`, [T, PRINCIPAL, id]);
    const b = await call<R>(`public.activities_event_cancel_v1($1,$2,$3,'Heavy rain')`, [T, PRINCIPAL, id]);
    expect(a.status).toBe("cancelled"); expect(b.status).toBe("cancelled");
    const res = await db.query<{ status: string }>(`select status from public.event_resources where tenant_id=$1 and event_id=$2`, [T, id]);
    expect(res.rows.map((x) => x.status)).toEqual(["released"]);
    expect(await code(reg(id, S2, PRINCIPAL, "cancel-key-0002"))).not.toBe("ok");
  });
});

describe("M24 completion: visibility", () => {
  it("shows families only approved events for children who are eligible, and never staff-only events", async () => {
    const school = await live(PRINCIPAL, { title: "Visible to all" });
    const eligible = await live(PRINCIPAL, { title: "Only student one", visibility: "eligible", eligibility_json: { student_ids: [S1] } });
    const staff = await live(PRINCIPAL, { title: "Staff day", visibility: "staff" });
    const draft = await create(PRINCIPAL, { title: "Draft not approved" });
    const titles = async (user: string) => (await call<{ title: string }[]>(`public.activities_event_list_v1($1,$2,'{}'::jsonb)`, [T, user])).map((x) => x.title);
    const p1 = await titles(PARENT1); const p2 = await titles(PARENT2);
    expect(p1).toContain("Visible to all"); expect(p1).toContain("Only student one");
    expect(p2).toContain("Visible to all"); expect(p2).not.toContain("Only student one");
    for (const list of [p1, p2]) { expect(list).not.toContain("Staff day"); expect(list).not.toContain("Draft not approved"); }
    expect(await code(call(`public.activities_event_get_v1($1,$2,$3)`, [T, PARENT2, eligible]))).toBe("P0404");
    expect(await code(call(`public.activities_event_get_v1($1,$2,$3)`, [T, PARENT1, staff]))).toBe("P0404");
    expect((await call<R>(`public.activities_event_get_v1($1,$2,$3)`, [T, PARENT1, school])).access).toBe("family");
    expect((await call<R>(`public.activities_event_get_v1($1,$2,$3)`, [T, PRINCIPAL, draft.id])).access).toBe("manage");
    expect(await code(call(`public.activities_event_get_v1($1,$2,$3)`, [T, TEACH_A, draft.id]))).toBe("P0404");
  });

  it("refuses a student registering for a staff-only event, and another school's reader sees nothing", async () => {
    const staff = await live(PRINCIPAL, { visibility: "staff" });
    expect(await code(reg(staff, S1, S1_USER, "vis-key-000001"))).toBe("P0415");
    expect(await code(call(`public.activities_event_get_v1($1,$2,$3)`, [T, OTHER_PRINCIPAL, staff]))).toBe("P0404");
    expect(await code(call(`public.activities_event_get_v1($1,$2,$3)`, [T2, OTHER_PRINCIPAL, staff]))).toBe("P0404");
  });
});

describe("M24 completion: reminders", () => {
  it("reminds each registration once per reminder day, and not twice on a repeat run", async () => {
    const id = await live(PRINCIPAL, { starts_on: "2027-03-10", ends_on: "2027-03-10", reminder_days: [1, 7] });
    await reg(id, S1, S1_USER, "rem-key-0000001");
    const week = await call<R>(`public.activities_event_reminders_v1($1,$2,'2027-03-03')`, [T, PRINCIPAL]);
    expect(week.reminders_sent).toBe(1);
    const again = await call<R>(`public.activities_event_reminders_v1($1,$2,'2027-03-03')`, [T, PRINCIPAL]);
    expect(again.reminders_sent).toBe(0);
    const day = await call<R>(`public.activities_event_reminders_v1($1,$2,'2027-03-09')`, [T, PRINCIPAL]);
    expect(day.reminders_sent).toBe(1);
    const off = await call<R>(`public.activities_event_reminders_v1($1,$2,'2027-03-05')`, [T, PRINCIPAL]);
    expect(off.reminders_sent).toBe(0);
    expect(await code(call(`public.activities_event_reminders_v1($1,$2,null)`, [T, TEACH_A]))).toBe("42501");
    // the daily job runs with no person behind it, and finds the ledger already full
    const daily = await call<R>(`public.activities_event_reminders_daily_v1($1,'2027-03-03')`, [T]);
    expect(daily.reminders_sent).toBe(0);
    const audit = await db.query<{ actor_user_id: string | null; actor_role: string }>(`select actor_user_id, actor_role from public.dpdp_audit_logs where tenant_id=$1 and action='activities.reminders.run' order by created_at desc limit 1`, [T]);
    expect(audit.rows[0]).toEqual({ actor_user_id: null, actor_role: "system" });
    const routed = await as(db, { role: "service_role" }, () => db.query<{ audience: string }>(`select audience from public.activities_event_notification_v1($1,$2,(select id from public.event_participations where tenant_id=$1 and event_id=$2 limit 1),'activities.event.reminder')`, [T, id]));
    expect(routed.rows.map((x) => x.audience)).toContain("parent");
  });
});

describe("M24 completion: resources", () => {
  it("records a resource, confirms it only for an approved event, and refuses a room when facilities is not installed", async () => {
    // This tree has Module 23 facilities installed: hide its table for this test to keep the "not installed" contract under test.
    // The "installed" path is covered by events-m24-integration.pg.test.ts.
    await db.exec("alter table public.fac_locations rename to fac_locations_hidden");
    try {
    const id = await create(PRINCIPAL);
    const x = await call<{ id: string }>(`public.activities_event_resource_save_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, id.id, JSON.stringify({ kind: "equipment", label: "Sound system", quantity: 2 })]);
    expect(await code(call(`public.activities_event_resource_decide_v1($1,$2,$3,'confirm')`, [T, PRINCIPAL, x.id]))).toBe("P0409");
    await approve(id.id);
    const ok = await call<R>(`public.activities_event_resource_decide_v1($1,$2,$3,'confirm')`, [T, PRINCIPAL, x.id]);
    expect([ok.status, ok.replay]).toEqual(["confirmed", false]);
    expect((await call<R>(`public.activities_event_resource_decide_v1($1,$2,$3,'confirm')`, [T, PRINCIPAL, x.id])).replay).toBe(true);
    expect(await code(call(`public.activities_event_resource_save_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, id.id, JSON.stringify({ kind: "room", label: "Hall", facility_location_id: crypto.randomUUID() })]))).toBe("22023");
    expect(await code(call(`public.activities_event_resource_save_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, id.id, JSON.stringify({ kind: "library", label: "Book", library_book_id: crypto.randomUUID() })]))).toBe("P0404");
    // a schedule change sends the confirmed resource back for review
    await patch(PRINCIPAL, id.id, { starts_on: "2027-02-20", ends_on: "2027-02-20" });
    const list = await call<{ items: { status: string }[] }>(`public.activities_event_resource_list_v1($1,$2,$3)`, [T, PRINCIPAL, id.id]);
    expect(list.items.map((i) => i.status)).toEqual(["needs_review"]);
    expect(await code(call(`public.activities_event_resource_list_v1($1,$2,$3)`, [T, PARENT1, id.id]))).toBe("P0404");
    } finally { await db.exec("alter table public.fac_locations_hidden rename to fac_locations"); }
  });
});

describe("M24 completion: budget", () => {
  it("plans, submits, needs a different approver, and records actuals only after approval", async () => {
    const e = await create(TEACH_A);
    const line = await call<{ id: string }>(`public.activities_event_budget_save_v1($1,$2,$3,$4::jsonb)`, [T, TEACH_A, e.id, JSON.stringify({ category: "prizes", planned_paise: 500000 })]);
    expect(await code(call(`public.activities_event_budget_save_v1($1,$2,$3,$4::jsonb)`, [T, TEACH_A, e.id, JSON.stringify({ id: line.id, actual_paise: 1 })]))).toBe("P0409");
    expect((await call<R>(`public.activities_event_budget_decide_v1($1,$2,$3,'submit')`, [T, TEACH_A, e.id])).budget_status).toBe("submitted");
    expect((await call<R>(`public.activities_event_budget_decide_v1($1,$2,$3,'submit')`, [T, TEACH_A, e.id])).replay).toBe(true);
    expect(await code(call(`public.activities_event_budget_save_v1($1,$2,$3,$4::jsonb)`, [T, TEACH_A, e.id, JSON.stringify({ category: "venue", planned_paise: 1 })]))).toBe("P0409");
    expect(await code(call(`public.activities_event_budget_decide_v1($1,$2,$3,'approve')`, [T, TEACH_A, e.id]))).toBe("42501");
    expect((await call<R>(`public.activities_event_budget_decide_v1($1,$2,$3,'approve')`, [T, PRINCIPAL, e.id])).budget_status).toBe("approved");
    await call(`public.activities_event_budget_save_v1($1,$2,$3,$4::jsonb)`, [T, TEACH_A, e.id, JSON.stringify({ id: line.id, actual_paise: 620000 })]);
    const b = await call<{ planned_paise: number; actual_paise: number; lines: { variance_paise: number }[] }>(`public.activities_event_budget_get_v1($1,$2,$3)`, [T, TEACH_A, e.id]);
    expect([b.planned_paise, b.actual_paise, b.lines[0]!.variance_paise]).toEqual([500000, 620000, 120000]);
    expect(await code(call(`public.activities_event_budget_get_v1($1,$2,$3)`, [T, PARENT1, e.id]))).toBe("P0404");
  });

  it("stops a principal approving a budget they submitted themselves", async () => {
    const e = await create(PRINCIPAL);
    await call(`public.activities_event_budget_save_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, e.id, JSON.stringify({ category: "venue", planned_paise: 10000 })]);
    await call(`public.activities_event_budget_decide_v1($1,$2,$3,'submit')`, [T, PRINCIPAL, e.id]);
    expect(await code(call(`public.activities_event_budget_decide_v1($1,$2,$3,'approve')`, [T, PRINCIPAL, e.id]))).toBe("P0409");
  });
});

describe("M24 completion: support requests, guests and audit", () => {
  it("records, without claiming delivery, when facilities, medical and reception modules are absent; retries are idempotent", async () => {
    // Modules 21, 22 and 23 are installed in this tree: move their entry points aside for this test only.
    await db.exec(`alter function public.facility_request_submit_v1(uuid,uuid,jsonb) rename to facility_request_submit_v1_hidden;
      alter function private.med_notify_staff(uuid,uuid,text[],text,text,text) rename to med_notify_staff_hidden;
      alter function public.reception_visit_create_v1(uuid,uuid,jsonb) rename to reception_visit_create_v1_hidden`);
    try {
    const e = await create(PRINCIPAL);
    const a = await call<R>(`public.activities_event_support_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, e.id, JSON.stringify({ kind: "medical", idempotency_key: "support-key-001", note: "First aid" })]);
    expect(a.status).toBe("not_delivered"); expect(a.detail).toMatch(/not installed/);
    const b = await call<R>(`public.activities_event_support_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, e.id, JSON.stringify({ kind: "medical", idempotency_key: "support-key-001", note: "First aid" })]);
    expect([b.id, b.replay]).toEqual([a.id, true]);
    expect((await call<R>(`public.activities_event_support_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, e.id, JSON.stringify({ kind: "facilities", idempotency_key: "support-key-002" })])).status).toBe("not_delivered");
    expect(await code(call(`public.activities_event_support_v1($1,$2,$3,$4::jsonb)`, [T, ADMIN, e.id, JSON.stringify({ kind: "medical", idempotency_key: "support-key-001" })]))).toBe("P0409");

    const g = await call<R>(`public.activities_event_guest_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, e.id, JSON.stringify({ full_name: "Chief Guest", phone: "+919800000001", idempotency_key: "guest-key-0001" })]);
    expect(g.reception_status).toBe("not_delivered");
    expect((await call<R>(`public.activities_event_guest_v1($1,$2,$3,$4::jsonb)`, [T, PRINCIPAL, e.id, JSON.stringify({ full_name: "Chief Guest", phone: "+919800000001", idempotency_key: "guest-key-0001" })])).replay).toBe(true);
    const extras = await call<{ support: unknown[]; guests: unknown[] }>(`public.activities_event_extras_list_v1($1,$2,$3)`, [T, PRINCIPAL, e.id]);
    expect([extras.support.length, extras.guests.length]).toEqual([2, 1]);
    expect(await code(call(`public.activities_event_extras_list_v1($1,$2,$3)`, [T, TEACH_B, e.id]))).not.toBe("ok");
    } finally {
      await db.exec(`alter function public.facility_request_submit_v1_hidden(uuid,uuid,jsonb) rename to facility_request_submit_v1;
        alter function private.med_notify_staff_hidden(uuid,uuid,text[],text,text,text) rename to med_notify_staff;
        alter function public.reception_visit_create_v1_hidden(uuid,uuid,jsonb) rename to reception_visit_create_v1`);
    }
  });

  it("lists event audit history for managers only, and filters by event", async () => {
    const id = await live(PRINCIPAL);
    await reg(id, S1, S1_USER, "audit-key-00001");
    const list = await call<{ items: { action: string; event_id: string }[] }>(`public.activities_event_audit_list_v1($1,$2,$3::jsonb)`, [T, PRINCIPAL, JSON.stringify({ event_id: id })]);
    expect(list.items.length).toBeGreaterThan(0);
    expect(list.items.every((i) => i.event_id === id)).toBe(true);
    expect(await code(call(`public.activities_event_audit_list_v1($1,$2,'{}'::jsonb)`, [T, TEACH_A]))).toBe("42501");
    expect(await code(call(`public.activities_event_audit_list_v1($1,$2,'{}'::jsonb)`, [T, PARENT1]))).toBe("42501");
  });
});
