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
