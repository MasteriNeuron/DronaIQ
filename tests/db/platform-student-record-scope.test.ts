import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb, denied } from "./harness";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as feeStatement } from "@/app/api/v1/fees/students/[studentId]/statement/route";
import { POST as feePayment } from "@/app/api/v1/fees/payments/route";

/** Campus scope for M9, M10, M11 and M15 student-linked records (20261231000410): two schools, two campuses, synthetic data. */
const north = "10000000-0000-4000-8000-000000000041", northMembership = "20000000-0000-4000-8000-000000000041";
let db: PGlite, st: (n: number) => string, stB: string;
const rec = (n: number, k: number) => `d${String(n).padStart(3, "0")}0000-0000-4000-8000-${String(k).padStart(12, "0")}`;
const KINDS: [string, string][] = [
  ["fee_payment", "fee_payments"], ["fee_waiver", "fee_waiver_requests"], ["fee_adjustment", "fee_adjustments"], ["exam_registration", "exam_candidate_registrations"],
  ["exam_reevaluation", "exam_reevaluation_requests"], ["exam_malpractice_case", "exam_malpractice_cases"], ["exam_supplementary_candidate", "exam_supplementary_candidates"],
  ["exam_omr_sheet", "exam_omr_sheets"], ["result_moderation", "result_moderation_proposals"], ["report_card_version", "report_card_versions"],
  ["transport_application", "transport_applications"], ["transport_incident", "transport_incidents"], ["transport_clearance_proposal", "transport_fee_clearance_history"],
];
/** Records for: 1 = main campus, 2 = north campus, 3 = unplaced, 4 = the other school. */
let students: [number, string, string][];
const ask = async (user: string, kind: string, record: string, tenant = T.A) =>
  (await db.query<{ ok: boolean }>("select public.platform_record_in_scope_v1($1, $2, $3, $4) ok", [tenant, user, kind, record])).rows[0]!.ok;

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; stB = fx.stuB(1); await seedEntitlements(db, [T.A, T.B]);
  students = [[1, T.A, st(1)], [2, T.A, st(14)], [3, T.A, st(17)], [4, T.B, stB]];
  await db.exec(`insert into auth.users (id) values ('${north}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${northMembership}', '${T.A}', '${north}', 'principal', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${T.A}', '${northMembership}', 'campus', '${C.north}');`);
  // Only the id -> student mapping is under test, so the throwaway tables are stripped to (tenant_id, id, student_id) instead of building each module's parent rows.
  for (const [, table] of KINDS) {
    const t = `public.${table}`;
    await db.exec(`do $$ declare r record; begin
      for r in select conname from pg_constraint where conrelid = '${t}'::regclass and contype = 'c' loop execute format('alter table ${t} drop constraint %I', r.conname); end loop;
      for r in select attname from pg_attribute a where attrelid = '${t}'::regclass and attnum > 0 and attnotnull and not attisdropped and attname not in ('id', 'tenant_id')
                 and not exists (select 1 from pg_index i where i.indrelid = a.attrelid and i.indisprimary and a.attnum = any (i.indkey)) loop
        execute format('alter table ${t} alter column %I drop not null', r.attname); end loop;
    end $$;`);
  }
  await db.exec("set session_replication_role = replica");
  for (const [i, [kind, table]] of KINDS.entries()) {
    for (const [n, tenant, student] of students) {
      const action = kind === "transport_clearance_proposal" ? [", action", ", 'proposed'"] : ["", ""];
      await db.exec(`insert into public.${table} (id, tenant_id, student_id${action[0]}) values ('${rec(i, n)}', '${tenant}', '${student}'${action[1]})`);
    }
  }
  await db.exec(`insert into public.transport_incidents (id, tenant_id) values ('${rec(99, 1)}', '${T.A}'); set session_replication_role = origin;`);
}, 300_000);

describe("platform_record_in_scope_v1", () => {
  it.each(KINDS.map(([k], i) => [k, i] as const))("%s: school-wide staff reach every campus of their school only; campus staff reach their campus only", async (kind, i) => {
    for (const n of [1, 2, 3]) expect(await ask(U.pA, kind, rec(i, n)), `school-wide ${n}`).toBe(true);
    expect([await ask(U.cpMain, kind, rec(i, 1)), await ask(U.cpMain, kind, rec(i, 2)), await ask(U.cpMain, kind, rec(i, 3))]).toEqual([true, false, false]);
    expect([await ask(north, kind, rec(i, 1)), await ask(north, kind, rec(i, 2))]).toEqual([false, true]);
    for (const user of [U.pA, U.cpMain]) expect(await ask(user, kind, rec(i, 4)), "other school").toBe(false);
    expect(await ask(U.pB, kind, rec(i, 1)), "school B staff on school A").toBe(false);
    expect(await ask(U.parent, kind, rec(i, 1)), "parents never pass through this function").toBe(false);
  });

  it("a plain student id follows the same rule, and an incident naming no student needs some campus scope at the school", async () => {
    expect([await ask(U.cpMain, "student", st(1)), await ask(U.cpMain, "student", st(14))]).toEqual([true, false]);
    for (const user of [U.pA, U.cpMain, north]) expect(await ask(user, "transport_incident", rec(99, 1))).toBe(true);
    for (const user of [U.pB, U.parent, U.outsider]) expect(await ask(user, "transport_incident", rec(99, 1))).toBe(false);
  });

  it("a list of students passes only when every one is in scope", async () => {
    const all = async (user: string, ids: string[]) => (await db.query<{ ok: boolean }>("select public.platform_students_in_scope_v1($1, $2, $3::uuid[]) ok", [T.A, user, ids])).rows[0]!.ok;
    expect(await all(U.cpMain, [st(1), st(2)])).toBe(true);
    expect(await all(U.cpMain, [st(1), st(14)])).toBe(false);
    expect(await all(U.pA, [st(1), st(14), st(17)])).toBe(true);
    expect(await all(U.pA, [st(1), stB])).toBe(false);
    expect(await all(U.pA, [])).toBe(false);
  });

  it("an unknown kind is an error and the functions are service-role only", async () => {
    expect(await denied(ask(U.pA, "nonsense", st(1)))).toBe("22023");
    const r = await db.query<{ n: string }>(`select p.proname n from pg_proc p where p.proname in ('platform_record_in_scope_v1','platform_students_in_scope_v1')
      and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(r.rows).toEqual([]);
  });
});

describe("over HTTP", () => {
  it("a campus principal gets 404 for another campus's fee statement and payment, and nothing is recorded", async () => {
    const get = (user: string, s: string) => hit(feeStatement as never, httpReq("GET", `/api/v1/fees/students/${s}/statement`, { user, tenant: T.A }), { params: Promise.resolve({ studentId: s }) } as never);
    expect((await get(U.cpMain, st(14))).status).toBe(404);
    const count = async () => (await db.query<{ n: number }>("select count(*)::int n from public.fee_payments")).rows[0]!.n;
    const before = await count();
    const res = await hit(feePayment as never, httpReq("POST", "/api/v1/fees/payments", { user: U.acct, tenant: T.A }, { student_id: stB, amount_paise: 100, method: "cash", idempotency_key: "scope-test-1" }), undefined as never);
    expect(res.status, res.text).toBe(404);
    expect(await count()).toBe(before);
  });
});

describe("route coverage", () => {
  const api = join(process.cwd(), "app/api/v1");
  const routes = (dir: string): string[] => readdirSync(join(api, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? routes(`${dir}/${e.name}`) : e.name === "route.ts" ? [`${dir}/${e.name}`] : []);
  it("every fee, exam, result and transport route addressed by a student-linked id calls the campus guard", () => {
    const linked = /\[(studentId|registrationId|requestId|caseId|candidateId|sheetId)\]|fees\/(payments|waivers|adjustments)\/\[id\]|report-card-versions\/\[id\]|results\/moderations\/\[id\]|transport\/fleet\/(applications|incidents|no-dues\/proposals)\/\[id\]/;
    // exams/reevaluations/[requestId] is a student's request; exams/adapter-requests/[requestId] is a system job and names no student.
    const unguarded = ["exams", "fees", "results", "transport"].flatMap(routes).filter((f) => linked.test(f) && !f.startsWith("exams/adapter-requests"))
      .filter((f) => !/assert(Students)?(In)?CampusScope\(/.test(readFileSync(join(api, f), "utf8")));
    expect(unguarded).toEqual([]);
  });
});
