/**
 * Welfare records (health profile, infirmary, discipline, scholarships) over HTTP: campus boundary for staff and the Module 4 access rule for guardians.
 * Real route handlers, permission gate and SQL on PGlite (multi-campus fixture); only sign-in is replaced. All data is synthetic.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as healthGet, PUT as healthPut } from "@/app/api/v1/welfare/health/[studentId]/route";
import { GET as infList, POST as infCreate } from "@/app/api/v1/welfare/infirmary/route";
import { GET as discList, POST as discCreate } from "@/app/api/v1/welfare/discipline/route";
import { POST as discReview } from "@/app/api/v1/welfare/discipline/[id]/review/route";
import { GET as schList, POST as schCreate } from "@/app/api/v1/welfare/scholarships/route";
import { POST as schDecide } from "@/app/api/v1/welfare/scholarships/[id]/decide/route";

let db: PGlite; let st: (n: number) => string;
const A = T.A, SESSION = "00000000-0000-4000-8000-0000000000e1", G = "00000000-0000-4000-8000-0000000000c1", NIL = "00000000-0000-4000-8000-0000000000aa";
const ask = async (h: unknown, method: string, path: string, user: string, body?: unknown, params: Record<string, string> = {}) =>
  hit(h as never, httpReq(method, path, { user, tenant: A }, body), { params: Promise.resolve(params) } as never) as Promise<{ status: number; json: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
const rows = async (sql: string) => (await db.query<Record<string, string>>(sql)).rows;
const students = (r: { json: { items: Array<{ student_id: string }> } }) => r.json.items.map((x) => x.student_id).sort();

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
  await db.exec(`insert into public.academic_sessions (id, tenant_id, name, starts_on, ends_on) values ('${SESSION}', '${A}', '2026-27', '2026-04-01', '2027-03-31')`);
  for (const n of [1, 14]) {
    await db.exec(`insert into public.student_health_profiles (tenant_id, student_id, blood_group) values ('${A}', '${st(n)}', 'O+');
      insert into public.infirmary_visits (tenant_id, academic_session_id, student_id, chief_complaint, outcome, recorded_by) values ('${A}', '${SESSION}', '${st(n)}', 'synthetic', 'returned_to_class', '${U.pA}');
      insert into public.student_discipline_records (tenant_id, academic_session_id, student_id, incident_date, category, severity, description, is_shared_with_parent, reported_by)
        values ('${A}', '${SESSION}', '${st(n)}', '2026-06-01', 'other', 'minor', 'synthetic', true, '${U.pA}');
      insert into public.student_scholarships (tenant_id, academic_session_id, student_id, scheme_name, scholarship_type, amount_paise, status, requested_by)
        values ('${A}', '${SESSION}', '${st(n)}', 'Synthetic', 'merit', 1000, 'applied', '${U.office}');`);
  }
  await db.exec(`insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${G}', '${A}', '${U.parent}', 'Synthetic Guardian', '+919000000000');
    insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values ('${A}', '${st(1)}', '${G}', 'mother');`);
}, 300_000);

describe("staff are limited to their campuses", () => {
  it("a main-campus principal lists main-campus records only; a school-wide principal lists both", async () => {
    for (const [h, path] of [[infList, "/api/v1/welfare/infirmary"], [discList, "/api/v1/welfare/discipline"], [schList, "/api/v1/welfare/scholarships"]] as const) {
      expect(students(await ask(h, "GET", path, U.cpMain))).toEqual([st(1)]);
      expect(students(await ask(h, "GET", path, U.pA))).toEqual([st(1), st(14)].sort());
      expect(students(await ask(h, "GET", `${path}?student_id=${st(14)}`, U.cpMain))).toEqual([]);
    }
  });
  it("another campus's health profile answers like a missing student, for reading and writing", async () => {
    const read = (n: string) => ask(healthGet, "GET", `/api/v1/welfare/health/${n}`, U.cpMain, undefined, { studentId: n });
    expect((await read(st(1))).status).toBe(200);
    expect((await read(st(14))).status).toBe(404);
    expect((await read(NIL)).status).toBe(404);
    expect((await ask(healthPut, "PUT", `/api/v1/welfare/health/${st(14)}`, U.cpMain, { blood_group: "A+" }, { studentId: st(14) })).status).toBe(404);
    expect((await rows(`select blood_group from public.student_health_profiles where student_id = '${st(14)}'`))[0]!.blood_group).toBe("O+");
    expect((await ask(healthPut, "PUT", `/api/v1/welfare/health/${st(1)}`, U.cpMain, { blood_group: "A+" }, { studentId: st(1) })).status).toBe(200);
  });
  it("cannot create a record for another campus's student", async () => {
    const before = await rows(`select (select count(*) from public.infirmary_visits) a, (select count(*) from public.student_discipline_records) b, (select count(*) from public.student_scholarships) c`);
    for (const [h, path, body] of [
      [infCreate, "infirmary", { chief_complaint: "synthetic", outcome: "returned_to_class" }],
      [discCreate, "discipline", { incident_date: "2026-06-02", category: "other", severity: "minor", description: "synthetic" }],
      [schCreate, "scholarships", { scheme_name: "Synthetic", scholarship_type: "merit", amount_paise: 500 }],
    ] as const) {
      expect((await ask(h, "POST", `/api/v1/welfare/${path}`, U.cpMain, { academic_session_id: SESSION, student_id: st(14), ...body })).status).toBe(404);
    }
    expect(await rows(`select (select count(*) from public.infirmary_visits) a, (select count(*) from public.student_discipline_records) b, (select count(*) from public.student_scholarships) c`)).toEqual(before);
  });
  it("cannot review or decide another campus's record by guessed id", async () => {
    const d = (await rows(`select id from public.student_discipline_records where student_id = '${st(14)}'`))[0]!.id!;
    const s = (await rows(`select id from public.student_scholarships where student_id = '${st(14)}'`))[0]!.id!;
    expect((await ask(discReview, "POST", `/api/v1/welfare/discipline/${d}/review`, U.cpMain, { status: "resolved" }, { id: d })).status).toBe(404);
    expect((await ask(schDecide, "POST", `/api/v1/welfare/scholarships/${s}/decide`, U.cpMain, { decision: "approve" }, { id: s })).status).toBe(404);
    expect((await rows(`select status from public.student_discipline_records where id = '${d}'`))[0]!.status).toBe("logged");
    expect((await rows(`select status from public.student_scholarships where id = '${s}'`))[0]!.status).toBe("applied");
  });
});

describe("guardians see a child only while the Module 4 rule allows it", () => {
  const view = async () => ({
    health: (await ask(healthGet, "GET", `/api/v1/welfare/health/${st(1)}`, U.parent, undefined, { studentId: st(1) })).status,
    infirmary: students(await ask(infList, "GET", "/api/v1/welfare/infirmary", U.parent)).length,
    discipline: students(await ask(discList, "GET", "/api/v1/welfare/discipline", U.parent)).length,
    scholarships: students(await ask(schList, "GET", "/api/v1/welfare/scholarships", U.parent)).length,
  });
  const link = (set: string) => db.exec(`update public.student_guardians set ${set} where guardian_id = '${G}'`);
  const NOTHING = { health: 403, infirmary: 0, discipline: 0, scholarships: 0 };
  it("a verified link with the default grants sees the child's records", async () => {
    expect(await view()).toEqual({ health: 200, infirmary: 1, discipline: 1, scholarships: 1 });
  });
  it("a suspended link sees nothing", async () => {
    await link("access_state = 'suspended'"); expect(await view()).toEqual(NOTHING); await link("access_state = 'active'");
  });
  it("an unverified link sees nothing", async () => {
    await link("verification_status = 'pending'"); expect(await view()).toEqual(NOTHING); await link("verification_status = 'verified'");
  });
  it("without the health grant, health and infirmary are withheld", async () => {
    await db.exec(`update public.fam_access_grants set allowed = false where category = 'health'`);
    expect(await view()).toEqual({ health: 403, infirmary: 0, discipline: 1, scholarships: 1 });
    await db.exec(`update public.fam_access_grants set allowed = true where category = 'health'`);
  });
});
