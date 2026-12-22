import { portalFetchJson } from "@/lib/portal/api";
import type { AttendanceMonth, Children, ClassLink, CertRequest, Exams, Homework, Leave, Overview, ReportCard, ReviewLeave, Ticket, Timetable } from "./types";

const F = "/api/v1/family";
type Opt = { signal?: AbortSignal };
const get = <T>(path: string, o?: Opt) => portalFetchJson<T>(path, { signal: o?.signal });
const send = <T>(path: string, body?: Record<string, unknown>, headers?: Record<string, string>) => portalFetchJson<T>(path, { method: "POST", body, headers });
const q = (id: string) => `student_id=${encodeURIComponent(id)}`;

/** Every call the family screens make. `tests/family-ui.test.ts` checks each path against the route files. */
export const api = {
  children: (o?: Opt) => get<Children>(`${F}/children`, o),
  overview: (id: string, o?: Opt) => get<Overview>(`${F}/overview?${q(id)}`, o),
  timetable: (id: string, o?: Opt) => get<Timetable>(`${F}/timetable?${q(id)}`, o),
  exams: (id: string, o?: Opt) => get<Exams>(`${F}/exams?${q(id)}`, o),
  leave: (id: string, o?: Opt) => get<{ items: Leave[] }>(`${F}/leave?${q(id)}`, o),
  askLeave: (b: Record<string, unknown>, key: string) => send<Leave>(`${F}/leave`, b, { "Idempotency-Key": key }),
  cancelLeave: (id: string) => send<Leave>(`${F}/leave/${id}/cancel`),
  reviewLeave: (status: string, o?: Opt) => get<{ items: ReviewLeave[] }>(`${F}/leave/review?status=${encodeURIComponent(status)}`, o),
  decideLeave: (id: string, decision: "approved" | "rejected", note: string) => send<Leave>(`${F}/leave/${id}/decide`, { decision, ...(note ? { note } : {}) }),
  /** Existing module endpoints, unchanged. */
  attendance: (role: "parent" | "student", month: string, o?: Opt) => get<{ month: string; items: AttendanceMonth[] }>(role === "parent" ? `/api/v1/attendance/my-children?month=${month}` : `/api/v1/attendance/me?month=${month}`, o),
  reportCards: (o?: Opt) => get<{ items: ReportCard[] }>("/api/v1/report-cards", o),
  homework: (o?: Opt) => get<{ items: Homework[] }>("/api/v1/homework", o),
  classLinks: (o?: Opt) => get<{ items: ClassLink[] }>("/api/v1/classroom-links", o),
  tickets: (o?: Opt) => get<{ items: Ticket[] }>("/api/v1/desk/tickets?limit=50", o),
  newTicket: (b: Record<string, unknown>) => send<Ticket>("/api/v1/desk/tickets", b),
  certRequests: (o?: Opt) => get<{ items: CertRequest[] } | CertRequest[]>("/api/v1/certificates/requests?limit=50", o),
} as const;

export const API_PATHS: ReadonlyArray<{ method: string; path: string }> = [
  ["GET", `${F}/children`], ["GET", `${F}/overview`], ["GET", `${F}/timetable`], ["GET", `${F}/exams`], ["GET", `${F}/leave`], ["POST", `${F}/leave`],
  ["POST", `${F}/leave/ID/cancel`], ["GET", `${F}/leave/review`], ["POST", `${F}/leave/ID/decide`],
  ["GET", "/api/v1/attendance/my-children"], ["GET", "/api/v1/attendance/me"], ["GET", "/api/v1/report-cards"], ["GET", "/api/v1/homework"], ["GET", "/api/v1/classroom-links"],
  ["GET", "/api/v1/desk/tickets"], ["POST", "/api/v1/desk/tickets"], ["GET", "/api/v1/certificates/requests"],
].map(([method, path]) => ({ method: method!, path: path! }));
