/**
 * Attendance and homework over HTTP: a section has no campus, so the student rows and writes of a campus-limited principal stay inside their campuses.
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

import { GET as daily } from "@/app/api/v1/attendance/sections/[sectionId]/daily/route";
import { GET as chronic } from "@/app/api/v1/attendance/chronic-absentees/route";
import { POST as mark } from "@/app/api/v1/attendance/sessions/mark/route";
import { GET as submissions } from "@/app/api/v1/homework/[id]/submissions/route";
import { POST as grade } from "@/app/api/v1/homework/[id]/submissions/[submissionId]/grade/route";

let db: PGlite; let st: (n: number) => string; let session: string; let section: string; let homework: string; const subs: Record<number, string> = {};
const A = T.A;
const ask = async (h: unknown, method: string, path: string, user: string, body?: unknown, params: Record<string, string> = {}) =>
  hit(h as never, httpReq(method, path, { user, tenant: A }, body), { params: Promise.resolve(params) } as never) as Promise<{ status: number; json: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
const one = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0]!.id;

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
  await db.exec("set session_replication_role = replica");
  // one section holding a main-campus student (1) and a north-campus student (14)
  session = await one(`insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ('${A}', 'Synthetic 26-27', current_date - 200, current_date + 160, true, 'active') returning id`);
  const klass = await one(`insert into public.classes (tenant_id, name, code) values ('${A}', 'Class Syn', 'SYN') returning id`);
  section = await one(`insert into public.sections (tenant_id, class_id, name) values ('${A}', '${klass}', 'A') returning id`);
  for (const n of [1, 14]) await db.exec(`insert into public.student_enrollments (tenant_id, student_id, academic_session_id, class_id, section_id, enrollment_status) values ('${A}', '${st(n)}', '${session}', '${klass}', '${section}', 'enrolled')`);
  const staff = await one(`insert into public.staff_profiles (tenant_id, employee_code, full_name) values ('${A}', 'SYN-1', 'Synthetic Teacher') returning id`);
  homework = await one(`insert into public.homework_assignments (tenant_id, academic_session_id, section_id, subject_id, assigned_by_staff_id, title, instructions, due_at, status)
    values ('${A}', '${session}', '${section}', gen_random_uuid(), '${staff}', 'Synthetic sums', 'synthetic', now() + interval '1 day', 'published') returning id`);
  for (const n of [1, 14]) subs[n] = await one(`insert into public.homework_submissions (tenant_id, assignment_id, student_id, status, submitted_at) values ('${A}', '${homework}', '${st(n)}', 'submitted', now()) returning id`);
  for (const [i, d] of [1, 2, 3, 4, 5].entries()) {
    const s = await one(`insert into public.attendance_sessions (tenant_id, academic_session_id, section_id, attendance_date, mode, period_no, status) values ('${A}', '${session}', '${section}', current_date - ${d + i}, 'daily', 0, 'submitted') returning id`);
    for (const n of [1, 14]) await db.exec(`insert into public.student_attendance_records (tenant_id, attendance_session_id, student_id, status) values ('${A}', '${s}', '${st(n)}', 'absent')`);
  }
  await db.exec("set session_replication_role = origin");
}, 300_000);

const ids = (items: Array<{ student_id: string }>) => items.map((i) => i.student_id).filter((i) => i === st(1) || i === st(14)).sort();

describe("attendance", () => {
  it("shows a main-campus principal only main-campus students; a school-wide principal sees both", async () => {
    const d = async (u: string) => ids((await ask(daily, "GET", `/api/v1/attendance/sections/${section}/daily`, u, undefined, { sectionId: section })).json.items);
    expect(await d(U.cpMain)).toEqual([st(1)]);
    expect(await d(U.pA)).toEqual([st(1), st(14)].sort());
    const c = async (u: string) => ids((await ask(chronic, "GET", `/api/v1/attendance/chronic-absentees?academic_session_id=${session}`, u)).json.items);
    expect(await c(U.cpMain)).toEqual([st(1)]);
    expect(await c(U.pA)).toEqual([st(1), st(14)].sort());
  });
  it("refuses a campus principal marking a student of another campus, and writes nothing", async () => {
    const n = async () => Number((await db.query<{ n: number }>(`select count(*)::int n from public.student_attendance_records`)).rows[0]!.n);
    const before = await n();
    const res = await ask(mark, "POST", "/api/v1/attendance/sessions/mark", U.cpMain, { academic_session_id: session, section_id: section, attendance_date: "2026-04-06", records: [{ student_id: st(1), status: "present" }, { student_id: st(14), status: "present" }] });
    expect(res.status).toBe(404);
    expect(await n()).toBe(before);
  });
});

describe("homework submissions", () => {
  it("are listed and counted only for the principal's campuses", async () => {
    const got = async (u: string) => (await ask(submissions, "GET", `/api/v1/homework/${homework}/submissions`, u, undefined, { id: homework })).json;
    expect(ids((await got(U.cpMain)).items)).toEqual([st(1)]);
    expect(ids((await got(U.pA)).items)).toEqual([st(1), st(14)].sort());
    expect((await got(U.cpMain)).summary).not.toEqual((await got(U.pA)).summary);
  });
  it("of another campus cannot be graded by guessed id", async () => {
    const res = await ask(grade, "POST", `/api/v1/homework/${homework}/submissions/${subs[14]}/grade`, U.cpMain, { status: "graded", teacher_feedback: "synthetic" }, { id: homework, submissionId: subs[14]! });
    expect(res.status).toBe(404);
    expect((await db.query<{ status: string }>(`select status from public.homework_submissions where id = '${subs[14]}'`)).rows[0]!.status).toBe("submitted");
  });
});
