import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { dayQuery, idParam, lessonPlanDecideSchema, lessonPlanListQuery, lessonPlanSchema, reviewQuery } from "./schemas";

type Any = Record<string, unknown>;
export interface TeacherCtx { tenantId: string; userId: string; role: string }

/** A database refusal becomes a safe API error. The 403 never says which rule refused (class, subject, campus or not a teacher). */
export function mapTeacherError(e: unknown): never {
  if (e instanceof ApiError) throw e;
  if (e instanceof RpcError) {
    switch (e.code) {
      case "42501": throw new ApiError(403, "forbidden", "You do not have access to this record");
      case "P0404": throw new ApiError(404, "not_found", "That record was not found");
      case "P0409": throw new ApiError(409, "conflict", e.message.replace(/^.*?: /, ""));
      case "22023": throw new ApiError(422, "invalid_value", e.message.replace(/^.*?: /, ""));
      default: throw new ApiError(500, "server_error");
    }
  }
  throw e;
}

/** The teacher reads and the lesson-plan workflow. The person comes from the session; every class, student and campus is checked by the database. */
export function createTeacherService(db: Rpc) {
  const run = async <T = Any>(fn: string, args: Record<string, unknown>): Promise<T> => { try { return await call<T>(db, fn, args); } catch (e) { return mapTeacherError(e); } };
  const base = (c: TeacherCtx) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId });
  const id = (raw: unknown) => idParam.parse(raw);
  return {
    classes: (c: TeacherCtx) => run("teacher_classes_v1", base(c)),
    roster: (c: TeacherCtx, sectionId: string, on?: string | null) => run("teacher_roster_v1", { ...base(c), p_section_id: id(sectionId), p_on: dayQuery.parse(on ?? undefined) ?? null }),
    student: (c: TeacherCtx, studentId: string) => run("teacher_student_v1", { ...base(c), p_student_id: id(studentId) }),
    timetable: (c: TeacherCtx, on?: string | null) => run("teacher_timetable_v1", { ...base(c), p_on: dayQuery.parse(on ?? undefined) ?? null }),
    marksStatus: (c: TeacherCtx) => run("teacher_marks_status_v1", base(c)),
    /** Throws 403 unless this teacher teaches this section (and subject, when given). Homework and marks entry call this before writing. */
    async require(c: TeacherCtx, sessionId: string, sectionId: string, subjectId: string | null): Promise<void> {
      const r = await run<{ allowed: boolean }>("teacher_authorize_v1", { ...base(c), p_session_id: id(sessionId), p_section_id: id(sectionId), p_subject_id: subjectId ? id(subjectId) : null });
      if (!r.allowed) throw new ApiError(403, "forbidden", "You do not have access to this record");
    },
    plans: {
      list: (c: TeacherCtx, q: Record<string, string | undefined>) => { const v = lessonPlanListQuery.parse(q); return run("teacher_lesson_plan_list_v1", { ...base(c), p_from: v.from ?? null, p_to: v.to ?? null, p_status: v.status ?? null }); },
      save: (c: TeacherCtx, body: unknown) => {
        const b = lessonPlanSchema.parse(body);
        return run("teacher_lesson_plan_save_v1", { ...base(c), p_id: b.id ?? null, p_section_id: b.section_id, p_subject_id: b.subject_id, p_plan_date: b.plan_date, p_period_no: b.period_no ?? null, p_title: b.title, p_objectives: b.objectives,
          p_activities: b.activities ?? null, p_resources: b.resources ?? null, p_homework_note: b.homework_note ?? null, p_expected_version: b.expected_version ?? null });
      },
      submit: (c: TeacherCtx, planId: string) => run("teacher_lesson_plan_submit_v1", { ...base(c), p_id: id(planId) }),
      remove: (c: TeacherCtx, planId: string) => run("teacher_lesson_plan_delete_v1", { ...base(c), p_id: id(planId) }),
      review: (c: TeacherCtx, q: Record<string, string | undefined>) => run("lesson_plan_review_list_v1", { ...base(c), p_status: reviewQuery.parse(q).status ?? "submitted" }),
      decide: (c: TeacherCtx, planId: string, body: unknown) => { const b = lessonPlanDecideSchema.parse(body); return run("lesson_plan_decide_v1", { ...base(c), p_id: id(planId), p_decision: b.decision, p_note: b.note ?? null }); },
    },
  };
}
export type TeacherService = ReturnType<typeof createTeacherService>;
