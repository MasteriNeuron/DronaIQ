import { describe, expect, it } from "vitest";
import { fakeDb } from "./helpers/fake-db";
import { ApiError } from "@/lib/api/errors";
import { RpcError } from "@/lib/db/rpc";
import { createHomeworkService } from "@/lib/modules/homework/service";
import { createTeacherService, mapTeacherError } from "@/lib/modules/teacher/service";
import { lessonPlanSchema } from "@/lib/modules/teacher/schemas";

const T = "t0000000-0000-4000-8000-000000000001";
const u = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000001`;
const SES = u(1), SEC = u(2), MATH = u(3), SCI = u(4), STAFF = u(5), USER = u(6);
const due = new Date(Date.now() + 86_400_000).toISOString();
const input = (subject: string) => ({ academic_session_id: SES, section_id: SEC, subject_id: subject, title: "Worksheet", instructions: "Do it", due_at: due });

function hw(assignments: Array<Record<string, unknown>>) {
  const db = fakeDb({ staff_profiles: [{ id: STAFF, tenant_id: T, user_id: USER }], teacher_assignments: assignments.map((a) => ({ tenant_id: T, academic_session_id: SES, staff_id: STAFF, section_id: SEC, ...a })) });
  return createHomeworkService(db.db as never);
}
const teacher = { tenantId: T, userId: USER, role: "teacher" };

describe("homework: a teacher assigned to one subject cannot set work for another (Module 20)", () => {
  it("allows the subject they teach", async () => {
    const r = await hw([{ subject_id: MATH }]).create(teacher, input(MATH));
    expect(r.subject_id).toBe(MATH);
  });
  it("refuses another subject of the same section", async () => {
    await expect(hw([{ subject_id: MATH }]).create(teacher, input(SCI))).rejects.toMatchObject({ status: 403 });
  });
  it("lets a class teacher or an all-subjects assignment cover every subject (unchanged behaviour)", async () => {
    expect((await hw([{ subject_id: null, is_class_teacher: true }]).create(teacher, input(SCI))).subject_id).toBe(SCI);
    expect((await hw([{ subject_id: null }]).create(teacher, input(MATH))).subject_id).toBe(MATH);
  });
  it("still refuses a section the teacher does not teach", async () => {
    await expect(hw([]).create(teacher, input(MATH))).rejects.toMatchObject({ status: 403 });
  });
});

describe("teacher service (direct API behaviour)", () => {
  const ctx = { tenantId: T, userId: USER, role: "teacher" };
  const failing = (code: string, message: string) => ({ rpc: async (fn: string) => ({ data: null, error: { code, message: `${fn}: ${message}` } }) });
  it("answers 403 with the same words whatever the reason: not a teacher, other class, other subject, other campus", async () => {
    for (const reason of ["teacher_access: not_teacher", "teacher_access: not_your_class", "teacher_access: not_your_student", "teacher_access: not_reviewer"]) {
      const e = await createTeacherService(failing("42501", reason) as never).student(ctx, SEC).catch((x) => x);
      expect(e).toBeInstanceOf(ApiError); expect(e.status).toBe(403); expect(e.message).toBe("You do not have access to this record");
    }
  });
  it("refuses malformed ids and dates before any database call", () => {
    let calls = 0;
    const svc = createTeacherService({ rpc: async () => { calls++; return { data: {}, error: null }; } } as never);
    for (const bad of ["", "1", "../../etc", "x'; drop table students;--"]) { expect(() => svc.roster(ctx, bad)).toThrow(); expect(() => svc.student(ctx, bad)).toThrow(); expect(() => svc.plans.submit(ctx, bad)).toThrow(); }
    expect(() => svc.timetable(ctx, "tomorrow")).toThrow();
    expect(() => svc.plans.decide(ctx, SEC, { decision: "maybe" })).toThrow();
    expect(() => svc.plans.save(ctx, { section_id: SEC, subject_id: MATH, plan_date: "2026-12-30", title: "x", objectives: "y" })).toThrow();
    expect(calls).toBe(0);
  });
  it("sends the actor from the session, never from the request body", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const svc = createTeacherService({ rpc: async (_f: string, a: Record<string, unknown>) => { seen.push(a); return { data: { items: [] }, error: null }; } } as never);
    await svc.plans.save(ctx, { section_id: SEC, subject_id: MATH, plan_date: "2026-12-30", title: "Fractions", objectives: "Add fractions" });
    expect(seen[0]).toMatchObject({ p_tenant_id: T, p_actor_id: USER });
    expect(() => lessonPlanSchema.parse({ section_id: SEC, subject_id: MATH, plan_date: "2026-12-30", title: "Fractions", objectives: "Add", staff_id: "x", p_actor_id: "y" })).toThrow();   // strict: no extra identity fields
  });
  it("require() refuses when the database says not allowed", async () => {
    const svc = createTeacherService({ rpc: async () => ({ data: { allowed: false }, error: null }) } as never);
    await expect(svc.require(ctx, SES, SEC, MATH)).rejects.toMatchObject({ status: 403 });
  });
  it("maps database errors to safe HTTP errors", () => {
    expect(() => mapTeacherError(new RpcError("f", "P0404", "x"))).toThrowError(expect.objectContaining({ status: 404 }));
    expect(() => mapTeacherError(new RpcError("f", "P0409", "this plan is approved"))).toThrowError(expect.objectContaining({ status: 409, message: "this plan is approved" }));
    expect(() => mapTeacherError(new RpcError("f", "22023", "add a title"))).toThrowError(expect.objectContaining({ status: 422 }));
    expect(() => mapTeacherError(new RpcError("f", "XX000", "secret internals"))).toThrowError(expect.objectContaining({ status: 500, message: expect.not.stringContaining("secret") }));
  });
});

import { createExamsService } from "@/lib/modules/exams/service";

describe("marks entry: subject and campus (Module 20)", () => {
  const TERM = u(10), SCHED = u(11), STU = u(12), STU2 = u(13);
  const marks = (...ids: string[]) => ({ marks: ids.map((s) => ({ student_id: s, section_id: SEC, theory_marks: 50, internal_marks: 10, attendance_flag: "present" })) });
  function ex(assignments: Array<Record<string, unknown>>, blocked: string[] = []) {
    const db = fakeDb({
      staff_profiles: [{ id: STAFF, tenant_id: T, user_id: USER }],
      teacher_assignments: assignments.map((a) => ({ tenant_id: T, academic_session_id: SES, staff_id: STAFF, section_id: SEC, ...a })),
      exam_schedules: [{ id: SCHED, tenant_id: T, exam_term_id: TERM, subject_id: SCI, class_id: u(14), max_theory_marks: 80, max_internal_marks: 20, pass_marks: 33, is_graded_only: false }],
      exam_terms: [{ id: TERM, tenant_id: T, academic_session_id: SES, status: "marks_entry" }],
      student_enrollments: [STU, STU2].map((s) => ({ tenant_id: T, student_id: s, academic_session_id: SES, section_id: SEC, enrollment_status: "enrolled" })),
      teacher_blocked: [{ ids: blocked }],
    });
    return createExamsService(db.db as never);
  }
  it("refuses marks for a subject the teacher does not teach in that section", async () => {
    await expect(ex([{ subject_id: MATH }]).enterMarks(teacher, SCHED, marks(STU))).rejects.toMatchObject({ status: 403 });
  });
  it("refuses marks for a student at a campus the teacher does not work at", async () => {
    await expect(ex([{ subject_id: SCI }], [STU2]).enterMarks(teacher, SCHED, marks(STU, STU2))).rejects.toMatchObject({ status: 403, message: expect.stringContaining("some of these students") });
  });
  it("lets the teacher of the subject, and the class teacher, pass the authorization step", async () => {
    for (const a of [[{ subject_id: SCI }], [{ subject_id: null, is_class_teacher: true }]]) {
      const e = await ex(a).enterMarks(teacher, SCHED, marks(STU)).then(() => null, (x: unknown) => x);
      expect((e as { status?: number } | null)?.status).not.toBe(403);
    }
  });
});
