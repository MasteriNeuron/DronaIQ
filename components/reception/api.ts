import { portalFetchJson } from "@/lib/portal/api";
import type { Analytics, AuditRow, Candidates, Dashboard, Emergency, Host, PassData, Pickup, Restriction, StudentHit, Visit, VisitDetail, VisitList } from "./types";

const RC = "/api/v1/reception";
type Opt = { signal?: AbortSignal };
const get = <T>(path: string, o?: Opt) => portalFetchJson<T>(path, { signal: o?.signal });
const send = <T>(path: string, body?: Record<string, unknown>, method: "POST" | "DELETE" = "POST") => portalFetchJson<T>(path, { method, body });
const qs = (o: Record<string, string | number | null | undefined>) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined && v !== "") p.set(k, String(v)); const s = p.toString(); return s ? `?${s}` : ""; };
const enc = encodeURIComponent;

/** Every call the reception screens make. `tests/reception-ui.test.ts` checks each path against the route files. */
export const api = {
  dashboard: (campusId: string | null, o?: Opt) => get<Dashboard>(`${RC}/dashboard${qs({ campus_id: campusId })}`, o),
  hosts: (q: string, campusId: string | null, o?: Opt) => get<{ items: Host[] }>(`${RC}/hosts${qs({ q, campus_id: campusId })}`, o),
  students: (q: string, o?: Opt) => get<{ items: StudentHit[] }>(`${RC}/students${qs({ q })}`, o),
  visits: (f: Record<string, string | number | null | undefined>, o?: Opt) => get<VisitList>(`${RC}/visits${qs(f)}`, o),
  visit: (id: string, o?: Opt) => get<VisitDetail>(`${RC}/visits/${enc(id)}`, o),
  createVisit: (b: Record<string, unknown>) => send<Visit>(`${RC}/visits`, b),
  checkIn: (id: string, b: Record<string, unknown>) => send<{ needs_approval: boolean; visit: Visit }>(`${RC}/visits/${enc(id)}/check-in`, b),
  checkOut: (id: string) => send<{ visit: Visit }>(`${RC}/visits/${enc(id)}/check-out`),
  decide: (id: string, decision: "approve" | "deny", note?: string, badge?: string) => send<{ visit: Visit }>(`${RC}/visits/${enc(id)}/decide`, { decision, ...(note ? { note } : {}), ...(badge ? { badge_no: badge } : {}) }),
  cancel: (id: string, reason: string) => send<{ visit: Visit }>(`${RC}/visits/${enc(id)}/cancel`, { reason }),
  reschedule: (id: string, start: string, end?: string) => send<{ visit: Visit }>(`${RC}/visits/${enc(id)}/reschedule`, { expected_start: start, ...(end ? { expected_end: end } : {}) }),
  pass: (id: string, o?: Opt) => get<PassData>(`${RC}/visits/${enc(id)}/pass`, o),
  verifyPass: (code: string) => send<{ valid: boolean; status?: string; visitor_name?: string; pass_no?: string; visit_id?: string }>(`${RC}/pass/verify`, { code }),
  linkDocument: (id: string, b: Record<string, unknown>) => send<{ id: string }>(`${RC}/visits/${enc(id)}/documents`, b),
  removeDocument: (id: string) => send<{ id: string }>(`${RC}/documents/${enc(id)}`, undefined, "DELETE"),
  mine: (o?: Opt) => get<{ rows: Visit[] }>(`${RC}/my-visitors`, o),
  restrictions: (status: string, o?: Opt) => get<{ items: Restriction[] }>(`${RC}/restrictions${qs({ status })}`, o),
  addRestriction: (b: Record<string, unknown>) => send<{ id: string }>(`${RC}/restrictions`, b),
  liftRestriction: (id: string, note: string) => send<{ id: string }>(`${RC}/restrictions/${enc(id)}/lift`, note ? { note } : {}),
  pickups: (f: Record<string, string | null | undefined>, o?: Opt) => get<{ rows: Pickup[] }>(`${RC}/pickups${qs(f)}`, o),
  candidates: (studentId: string, o?: Opt) => get<Candidates>(`${RC}/pickups/candidates${qs({ student_id: studentId })}`, o),
  requestPickup: (b: Record<string, unknown>) => send<{ otp_sent: boolean; pass: Pickup }>(`${RC}/pickups`, b),
  decidePickup: (id: string, decision: "approve" | "deny") => send<{ approved: boolean; pass: Pickup }>(`${RC}/pickups/${enc(id)}/decide`, { decision }),
  cancelPickup: (id: string) => send<{ pass: Pickup }>(`${RC}/pickups/${enc(id)}/cancel`),
  handover: (id: string, b: Record<string, unknown>) => send<{ released: boolean; pass: Pickup }>(`${RC}/pickups/${enc(id)}/handover`, b),
  emergency: (campusId: string | null, o?: Opt) => get<Emergency>(`${RC}/emergency${qs({ campus_id: campusId })}`, o),
  markEmergency: (id: string, state: "accounted" | "missing" | "clear") => send<{ visit: Visit }>(`${RC}/emergency/${enc(id)}/mark`, { state }),
  documents: (q: string, o?: Opt) => get<{ items: { id: string; title: string; category: string }[] }>(`/api/v1/documents${qs({ q, limit: 12 })}`, o),
  analytics: (f: Record<string, string | null | undefined>, o?: Opt) => get<Analytics>(`${RC}/analytics${qs(f)}`, o),
  audit: (f: Record<string, string | number | null | undefined>, o?: Opt) => get<{ total: number; rows: AuditRow[] }>(`${RC}/audit${qs(f)}`, o),
} as const;

export const API_PATHS: ReadonlyArray<{ method: string; path: string }> = ([
  ["GET", `${RC}/dashboard`], ["GET", `${RC}/hosts`], ["GET", `${RC}/students`], ["GET", `${RC}/visits`], ["POST", `${RC}/visits`], ["GET", `${RC}/visits/ID`],
  ["POST", `${RC}/visits/ID/check-in`], ["POST", `${RC}/visits/ID/check-out`], ["POST", `${RC}/visits/ID/decide`], ["POST", `${RC}/visits/ID/cancel`], ["POST", `${RC}/visits/ID/reschedule`],
  ["GET", `${RC}/visits/ID/pass`], ["POST", `${RC}/pass/verify`], ["POST", `${RC}/visits/ID/documents`], ["DELETE", `${RC}/documents/ID`], ["GET", `${RC}/my-visitors`],
  ["GET", `${RC}/restrictions`], ["POST", `${RC}/restrictions`], ["POST", `${RC}/restrictions/ID/lift`],
  ["GET", `${RC}/pickups`], ["GET", `${RC}/pickups/candidates`], ["POST", `${RC}/pickups`], ["POST", `${RC}/pickups/ID/decide`], ["POST", `${RC}/pickups/ID/cancel`], ["POST", `${RC}/pickups/ID/handover`],
  ["GET", `${RC}/emergency`], ["POST", `${RC}/emergency/ID/mark`], ["GET", `${RC}/analytics`], ["GET", "/api/v1/documents"], ["GET", `${RC}/audit`],
] as const).map(([method, path]) => ({ method, path }));
