/**
 * A guardian's link is not the same as a guardian's access: a suspended, unverified or restricted link must open nothing.
 * Real route handlers and services, permission gate and SQL on PGlite; only sign-in is replaced. All data is synthetic.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements, adminClientMock } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as statement } from "@/app/api/v1/fees/students/[studentId]/statement/route";
import { GET as noDues } from "@/app/api/v1/fees/students/[studentId]/no-dues/route";
import { GET as cardList } from "@/app/api/v1/results/report-card-versions/route";
import { isGuardianOfStudent } from "@/lib/modules/certificates/sis-data-adapter";
import { createGateService } from "@/lib/modules/gate/service";
import { createActivitiesEventsV1 } from "@/lib/modules/activities/events-v1";
import { loadPrintDocument } from "@/lib/print/load";

let db: PGlite; let st: (n: number) => string;
const A = T.A, G = "00000000-0000-4000-8000-0000000000c1", SESSION = "00000000-0000-4000-8000-0000000000e1";
const ask = async (h: unknown, path: string, params: Record<string, string> = {}) =>
  hit(h as never, httpReq("GET", path, { user: U.parent, tenant: A }), { params: Promise.resolve(params) } as never) as Promise<{ status: number; json: any; text: string }>; // eslint-disable-line @typescript-eslint/no-explicit-any
const client = () => adminClientMock().createAdminClient() as never;
const actor = { tenantId: A, userId: U.parent, role: "parent" } as never;
const link = async (state: "active" | "suspended" | "pending") => {
  await db.exec(`set session_replication_role = replica;
    update public.student_guardians set access_state = '${state === "suspended" ? "suspended" : "active"}', verification_status = '${state === "pending" ? "pending" : "verified"}' where guardian_id = '${G}';
    set session_replication_role = origin;`);
};
let payment = "";

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
  await db.exec(`insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on) values ('${SESSION}', '${A}', '2026-27', '2026-04-01', '2027-03-31');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${G}', '${A}', '${U.parent}', 'Synthetic Guardian', '+919000000000');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values ('${A}', '${st(1)}', '${G}', 'mother');
    insert into public.school_events (id, tenant_id, academic_session_id, title, event_type, starts_on, ends_on, approval_status, approved_by, approved_at) values ('00000000-0000-4000-8000-0000000000f1', '${A}', '${SESSION}', 'Synthetic day', 'sports_day', '2026-12-01', '2026-12-01', 'approved', '${U.pA}', now());
    set session_replication_role = replica;
    insert into public.student_gate_passes (tenant_id, pass_no, student_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, created_by) values ('${A}', 'SYN-1', '${st(1)}', 'Synthetic', '+919000000001', 'mother', 'synthetic', 'written_note_verified', '${U.office}');
    insert into public.event_participations (tenant_id, event_id, student_id) values ('${A}', '00000000-0000-4000-8000-0000000000f1', '${st(1)}');
    insert into public.report_card_versions (tenant_id, published_snapshot_id, student_id, academic_session_id, exam_term_id, section_id, version_number, verification_code, school_snapshot_json, academic_snapshot_json, report_card_json, payload_sha256, published_by)
      values ('${A}', gen_random_uuid(), '${st(1)}', '${SESSION}', gen_random_uuid(), gen_random_uuid(), 1, 'SYN-VERIFY-1', '{}', '{}', '{}', repeat('a', 64), '${U.pA}');
    set session_replication_role = origin;`);
  payment = (await db.query<{ id: string }>(`insert into public.fee_payments (tenant_id, student_id, amount_paise, unallocated_paise, method, idempotency_key) values ('${A}', '${st(1)}', 100000, 100000, 'cash', 'synthetic-g') returning id`)).rows[0]!.id;
}, 300_000);

const surfaces: Array<[string, () => Promise<boolean>]> = [
  ["fee statement", async () => (await ask(statement, `/api/v1/fees/students/${st(1)}/statement?academic_session_id=${SESSION}`, { studentId: st(1) })).status === 200],
  ["no-dues status", async () => (await ask(noDues, `/api/v1/fees/students/${st(1)}/no-dues?academic_session_id=${SESSION}`, { studentId: st(1) })).status === 200],
  ["certificate guardian check", () => isGuardianOfStudent(client(), A, U.parent, st(1))],
  ["gate pass list", async () => (await createGateService(client()).listStudentPasses(actor)).length > 0],
  ["printed fee receipt", async () => (await loadPrintDocument("fee-receipt", payment, { userId: U.parent, email: null, tenantId: A, tenantSlug: "a", schoolName: "A", role: "parent", designation: null } as never)) !== null],
];

describe.each(surfaces)("%s", (_name, sees) => {
  it("opens for a verified, active guardian and closes when the link is suspended or unverified", async () => {
    await link("active"); expect(await sees()).toBe(true);
    await link("suspended"); expect(await sees()).toBe(false);
    await link("pending"); expect(await sees()).toBe(false);
  });
});

describe("report cards, activity participation and bus alerts", () => {
  const cards = async () => { const r = await ask(cardList, "/api/v1/results/report-card-versions"); return r.status === 200 ? (r.json.items ?? r.json).length : 0; };
  const events = async () => (await createActivitiesEventsV1(client()).listEventParticipations(actor, '00000000-0000-4000-8000-0000000000f1').catch((e) => { if ((e as { status?: number }).status === 404) return { items: [] }; throw e; }) as { items: unknown[] }).items.length;
  const alertLinks = async () => (await db.query<{ r: unknown[] }>(`select public.transport_alert_links_v1('${A}', array['${st(1)}']::uuid[]) r`)).rows[0]!.r.length;
  for (const [name, count] of [["report card versions", cards], ["event participations", events], ["bus alert recipients", alertLinks]] as const) {
    it(`${name}: one for a verified, active guardian; none when suspended or unverified`, async () => {
      await link("active"); expect(await count()).toBe(1);
      await link("suspended"); expect(await count()).toBe(0);
      await link("pending"); expect(await count()).toBe(0);
    });
  }
  it("bus alerts are not sent to a guardian who has turned alerts off", async () => {
    await link("active");
    await db.exec(`update public.student_guardians set receives_alerts = false where guardian_id = '${G}'`);
    expect(await alertLinks()).toBe(0);
    await db.exec(`update public.student_guardians set receives_alerts = true where guardian_id = '${G}'`);
  });
});

describe("database functions apply the same rule", () => {
  const one = async (sql: string) => (await db.query<{ r: unknown }>(`select ${sql} r`)).rows[0]!.r;
  const yes: Array<[string, () => Promise<boolean>]> = [
    ["exam result requests", async () => (await one(`private.exam_acts_for_student('${A}', '${st(1)}', '${U.parent}')`)) === true],
    ["helpdesk student link", async () => (await one(`private.hdk_student_link_ok('${A}', '${U.parent}', 'guardian', '${st(1)}')`)) === true],
    ["student support guardian", async () => (await one(`private.sup_guardian_of('${A}', '${U.parent}', '${st(1)}')`)) !== null],
    ["event family", async () => ((await one(`private.m24_my_students('${A}', '${U.parent}')`)) as string[]).length === 1],
    ["assistant context", async () => ((await one(`public.ai_context('${A}', '${U.parent}')`)) as { students: unknown[] }).students.length === 1],
    ["library message recipients", async () => {
      const r = await db.query<{ n: number }>(`select jsonb_array_length(private.library_borrower_recipients('${A}', '${st(1)}', null)) n`);
      return r.rows[0]!.n > 0;
    }],
  ];
  for (const [name, sees] of yes) {
    it(name, async () => {
      if (name === "library message recipients") await db.exec(`insert into public.library_adapters (tenant_id, adapter_key, status) values ('${A}', 'guardian_access', 'available') on conflict (tenant_id, adapter_key) do update set status = 'available'`);
      await link("active"); expect(await sees()).toBe(true);
      await link("suspended"); expect(await sees()).toBe(false);
      await link("pending"); expect(await sees()).toBe(false);
    });
  }
  it("a suspended guardian cannot register a child for an event, give consent or start a conversation", async () => {
    await link("suspended");
    for (const sql of [
      `public.activities_event_register_v1('${A}', '${U.parent}', '00000000-0000-4000-8000-0000000000f1', '${st(1)}', null, 'syn-register-1', null, null, null, null)`,
      `public.activities_event_consent_v1('${A}', '${U.parent}', '00000000-0000-4000-8000-0000000000f1', '${st(1)}', 'granted')`,
      `public.messaging_create_conversation('${A}', '${U.parent}', 'parent', '{"student_id":"${st(1)}","subject":"synthetic","body":"synthetic"}'::jsonb, now(), 21, 7)`,
    ]) await expect(one(sql)).rejects.toThrow(/not|guardian|allowed/i);
  });
  it("a suspended guardian cannot read, list or post in a thread opened before the suspension, and is not notified of replies", async () => {
    await link("active");
    const thread = "00000000-0000-4000-8000-0000000000f7", teacher = { id: "00000000-0000-4000-8000-0000000000f8", user_id: U.teacher };
    await db.exec(`insert into public.staff_profiles (id, tenant_id, user_id, employee_code, full_name) values ('${teacher.id}', '${A}', '${teacher.user_id}', 'SYN-T1', 'Synthetic Teacher') on conflict do nothing`);
    await db.exec(`insert into public.pt_conversations (id, tenant_id, student_id, guardian_id, staff_id, subject, last_message_at) values ('${thread}', '${A}', '${st(1)}', '${G}', '${teacher.id}', 'synthetic', now())`);
    const list = async () => ((await one(`public.messaging_list_conversations('${A}', '${U.parent}', 'parent', 30, 0)`)) as { items: unknown[] }).items.length;
    const notices = async () => Number(await one(`(select count(*)::int from public.in_app_notifications where tenant_id = '${A}' and user_id = '${U.parent}')`));
    const reply = () => one(`private.pt_insert_message('${A}', (select c from public.pt_conversations c where c.id = '${thread}'), '${teacher.user_id}', 'teacher', 'synthetic reply', null, now(), 21, 7)`);
    expect(await list()).toBe(1);
    let before = await notices(); await reply(); expect(await notices()).toBe(before + 1);
    await link("suspended");
    expect(await list()).toBe(0);
    before = await notices(); await reply(); expect(await notices()).toBe(before);
    await expect(one(`public.messaging_get_conversation('${A}', '${U.parent}', 'parent', '${thread}', 50)`)).rejects.toThrow(/not allowed/);
    await expect(one(`public.messaging_post_message('${A}', '${U.parent}', 'parent', '${thread}', 'synthetic', null, now(), 21, 7)`)).rejects.toThrow(/not part/);
  });
});
