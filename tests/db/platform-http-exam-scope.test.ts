/**
 * Examination marks and report cards over HTTP stay inside a campus-limited principal's campuses, for reads and for single-student actions.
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

import { GET as marks, POST as enterMarks } from "@/app/api/v1/exams/schedules/[scheduleId]/marks/route";
import { GET as cards } from "@/app/api/v1/report-cards/route";
import { GET as card } from "@/app/api/v1/report-cards/[id]/route";
import { POST as need } from "@/app/api/v1/exams/seating-needs/route";
import { POST as malpractice } from "@/app/api/v1/exams/malpractice-cases/route";
import { POST as incident } from "@/app/api/v1/exams/incidents/[incidentId]/route";

let db: PGlite; let st: (n: number) => string; let schedule: string; const card_: Record<number, string> = {}; let incident14: string;
const A = T.A;
const ask = async (h: unknown, method: string, path: string, user: string, body?: unknown, params: Record<string, string> = {}) =>
  hit(h as never, httpReq(method, path, { user, tenant: A }, body), { params: Promise.resolve(params) } as never) as Promise<{ status: number; json: any }>; // eslint-disable-line @typescript-eslint/no-explicit-any
const one = async (sql: string) => (await db.query<{ id: string }>(sql)).rows[0]!.id;
const R = "gen_random_uuid()";

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
  await db.exec("set session_replication_role = replica");
  const term = await one(`insert into public.exam_terms (tenant_id, academic_session_id, name, term_code) values ('${A}', ${R}, 'Synthetic term', 'SYN') returning id`);
  schedule = await one(`insert into public.exam_schedules (tenant_id, exam_term_id, class_id, subject_id) values ('${A}', '${term}', ${R}, ${R}) returning id`);
  const session = (await db.query<{ academic_session_id: string }>(`select academic_session_id from public.exam_terms where id = '${term}'`)).rows[0]!.academic_session_id;
  for (const n of [1, 14]) {
    await db.exec(`insert into public.exam_marks (tenant_id, exam_schedule_id, section_id, student_id) values ('${A}', '${schedule}', ${R}, '${st(n)}')`);
    card_[n] = await one(`insert into public.report_cards (tenant_id, academic_session_id, exam_term_id, student_id, section_id, snapshot_json, result_status, payload_sha256, verification_code)
      values ('${A}', '${session}', '${term}', '${st(n)}', ${R}, '{}', 'pass', 'synthetic', 'SYN-${n}') returning id`);
  }
  incident14 = await one(`insert into public.exam_incidents (tenant_id, code, session_id, student_id, kind, severity, description, reported_by) values ('${A}', 'INC-1', ${R}, '${st(14)}', 'other', 'low', 'synthetic incident', '${U.pA}') returning id`);
  await db.exec("set session_replication_role = origin");
}, 300_000);

const students = (items: Array<{ student_id: string }>) => items.map((i) => i.student_id).sort();

describe("a main-campus principal and north-campus examination records", () => {
  it("reads only their campuses' marks and report cards; a school-wide principal reads both", async () => {
    const m = async (u: string) => { const r = await ask(marks, "GET", `/api/v1/exams/schedules/${schedule}/marks`, u, undefined, { scheduleId: schedule }); if (r.status !== 200) throw new Error(JSON.stringify(r)); return students(r.json.items); };
    expect(await m(U.cpMain)).toEqual([st(1)]);
    expect(await m(U.pA)).toEqual([st(1), st(14)].sort());
    const c = async (u: string) => students((await ask(cards, "GET", "/api/v1/report-cards", u)).json.items);
    expect(await c(U.cpMain)).toEqual([st(1)]);
    expect(await c(U.pA)).toEqual([st(1), st(14)].sort());
    expect((await ask(card, "GET", `/api/v1/report-cards/${card_[14]}`, U.cpMain, undefined, { id: card_[14]! })).status).toBe(404);
    expect((await ask(card, "GET", `/api/v1/report-cards/${card_[1]}`, U.cpMain, undefined, { id: card_[1]! })).status).toBe(200);
  });
  it("cannot act on a north-campus student by id", async () => {
    const calls: Array<[unknown, string, unknown, Record<string, string>]> = [
      [enterMarks, `/api/v1/exams/schedules/${schedule}/marks`, { marks: [{ student_id: st(14), section_id: st(1), theory_marks: 1 }] }, { scheduleId: schedule }],
      [need, "/api/v1/exams/seating-needs", { student_id: st(14), need_kind: "front_row", source_ref: "syn-ref", source_module: "exams" }, {}],
      [malpractice, "/api/v1/exams/malpractice-cases", { session_id: st(1), student_id: st(14), allegation_kind: "copying", summary: "synthetic summary" }, {}],
      [incident, `/api/v1/exams/incidents/${incident14}`, { action: "note", text: "synthetic note" }, { incidentId: incident14 }],
    ];
    for (const [h, path, body, params] of calls) expect((await ask(h, "POST", path, U.cpMain, body, params)).status, path).toBe(404);
  });
});
