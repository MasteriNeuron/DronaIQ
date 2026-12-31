import { portalFetchJson } from "@/lib/portal/api";
import type { Classes, HomeworkItem, LessonPlan, MarkRow, MarksStatusRow, Roster, StaffLeave, StudentRecord, TeacherTimetable } from "./types";

const TC = "/api/v1/teacher";
type Opt = { signal?: AbortSignal };
const get = <T>(path: string, o?: Opt) => portalFetchJson<T>(path, { signal: o?.signal });
const send = <T>(path: string, body?: Record<string, unknown>, method: "POST" | "DELETE" = "POST") => portalFetchJson<T>(path, { method, body });

/** Every call the teacher screens make. `tests/teacher-ui.test.ts` checks each path against the route files. */
export const api = {
  classes: (o?: Opt) => get<Classes>(`${TC}/classes`, o),
  roster: (sectionId: string, o?: Opt) => get<Roster>(`${TC}/classes/${encodeURIComponent(sectionId)}/roster`, o),
  student: (id: string, o?: Opt) => get<StudentRecord>(`${TC}/students/${encodeURIComponent(id)}`, o),
  timetable: (date: string | null, o?: Opt) => get<TeacherTimetable>(`${TC}/timetable${date ? `?date=${date}` : ""}`, o),
  marksStatus: (o?: Opt) => get<{ items: MarksStatusRow[] }>(`${TC}/marks-status`, o),
  plans: (status: string | null, o?: Opt) => get<{ items: LessonPlan[] }>(`${TC}/lesson-plans${status ? `?status=${status}` : ""}`, o),
  savePlan: (b: Record<string, unknown>) => send<LessonPlan>(`${TC}/lesson-plans`, b),
  submitPlan: (id: string) => send<LessonPlan>(`${TC}/lesson-plans/${id}/submit`),
  deletePlan: (id: string) => send<{ deleted: boolean }>(`${TC}/lesson-plans/${id}`, undefined, "DELETE"),
  reviewPlans: (status: string, o?: Opt) => get<{ items: LessonPlan[] }>(`${TC}/lesson-plans/review?status=${status}`, o),
  decidePlan: (id: string, decision: "approved" | "returned", note: string) => send<LessonPlan>(`${TC}/lesson-plans/${id}/decide`, { decision, ...(note ? { note } : {}) }),
  /** Existing module endpoints, unchanged. */
  markAttendance: (b: Record<string, unknown>) => send<Record<string, unknown>>("/api/v1/attendance/sessions/mark", b),
  marks: (scheduleId: string, o?: Opt) => get<{ items: MarkRow[] }>(`/api/v1/exams/schedules/${scheduleId}/marks`, o),
  enterMarks: (scheduleId: string, b: Record<string, unknown>) => send<Record<string, unknown>>(`/api/v1/exams/schedules/${scheduleId}/marks`, b),
  homework: (sectionId: string | null, o?: Opt) => get<{ items: HomeworkItem[] }>(`/api/v1/homework${sectionId ? `?section_id=${sectionId}` : ""}`, o),
  createHomework: (b: Record<string, unknown>) => send<HomeworkItem>("/api/v1/homework", b),
  leave: (o?: Opt) => get<{ items: StaffLeave[] }>("/api/v1/leave/requests", o),
  applyLeave: (b: Record<string, unknown>) => send<StaffLeave>("/api/v1/leave/requests", b),
  cancelLeave: (id: string) => send<StaffLeave>(`/api/v1/leave/requests/${id}/cancel`),
} as const;

export const API_PATHS: ReadonlyArray<{ method: string; path: string }> = ([
  ["GET", `${TC}/classes`], ["GET", `${TC}/classes/ID/roster`], ["GET", `${TC}/students/ID`], ["GET", `${TC}/timetable`], ["GET", `${TC}/marks-status`],
  ["GET", `${TC}/lesson-plans`], ["POST", `${TC}/lesson-plans`], ["POST", `${TC}/lesson-plans/ID/submit`], ["DELETE", `${TC}/lesson-plans/ID`],
  ["GET", `${TC}/lesson-plans/review`], ["POST", `${TC}/lesson-plans/ID/decide`],
  ["POST", "/api/v1/attendance/sessions/mark"], ["GET", "/api/v1/exams/schedules/ID/marks"], ["POST", "/api/v1/exams/schedules/ID/marks"],
  ["GET", "/api/v1/homework"], ["POST", "/api/v1/homework"], ["GET", "/api/v1/leave/requests"], ["POST", "/api/v1/leave/requests"], ["POST", "/api/v1/leave/requests/ID/cancel"],
] as const).map(([method, path]) => ({ method, path }));
