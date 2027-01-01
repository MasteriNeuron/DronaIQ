export interface ExtDashboard {
  published_programmes: number;
  active_enrolments: number;
  waitlisted_count: number;
  pending_approvals: number;
  today_sessions: number;
  checked_in_now: number;
  restricted_pickup_alerts: number;
  club_links_active: number;
}

export interface ExtProgramme {
  id: string;
  campus_id: string;
  club_id: string | null;
  code: string;
  title: string;
  category: string;
  description: string | null;
  age_min: number | null;
  age_max: number | null;
  grade_min: string | null;
  grade_max: string | null;
  capacity: number;
  active_enrolments: number;
  waitlisted_count: number;
  waitlist_enabled: boolean;
  waitlist_limit: number;
  min_staff_ratio: number;
  fee_amount_paise: number;
  billing_cycle: string;
  allow_overlap: boolean;
  requires_approval: boolean;
  starts_on: string;
  ends_on: string;
  schedule_summary: string | null;
  venue_label: string | null;
  status: string;
  version: number;
}

export interface ExtClubItem {
  id: string;
  name: string;
  category: string | null;
  max_members: number | null;
  is_active: boolean;
}

export interface ExtClubLink {
  id: string;
  club_id: string;
  club_name: string;
  club_category: string | null;
  programme_id: string;
  programme_title: string;
  campus_id: string;
  recurrence_rule: string | null;
  lead_instructor_user_id: string | null;
  status: string;
}

export interface ExtEnrolment {
  id: string;
  programme_id: string;
  programme_title: string;
  student_id: string;
  student_name: string;
  campus_id: string;
  status: string;
  waitlist_position: number | null;
  initiated_by_role: string;
  ended_reason: string | null;
  created_at: string;
}

export interface ExtSession {
  id: string;
  programme_id: string;
  programme_title: string;
  campus_id: string;
  title: string;
  session_date: string;
  starts_at: string;
  ends_at: string;
  venue_label: string | null;
  min_staff_required: number;
  assigned_staff_count?: number;
  status: string;
  notes: string | null;
}

export interface ExtSupervisionCheck {
  session_id: string;
  assigned_staff: number;
  active_students: number;
  min_staff_ratio: number;
  required_staff: number;
  meets_supervision: boolean;
}

export interface ExtStaffAssignment {
  id: string;
  programme_id: string;
  programme_title?: string;
  session_id: string | null;
  campus_id: string;
  staff_user_id: string;
  role: string;
  is_substitute: boolean;
  availability_note: string | null;
  status: string;
}

export interface ExtDuty {
  id: string;
  user_id: string;
  role: string;
  campus_id: string | null;
  granted_at: string;
}

export interface ExtAttendanceRow {
  id: string;
  session_id: string;
  programme_id: string;
  student_id: string;
  student_name: string;
  campus_id: string;
  status: string;
  checked_in_at: string | null;
  checked_out_at: string | null;
  correction_reason: string | null;
  notes: string | null;
  has_restricted_pickup: boolean;
}

export interface ExtPickupAuth {
  id: string;
  student_id: string;
  student_name?: string;
  campus_id: string;
  guardian_id: string | null;
  person_name: string;
  relationship: string;
  phone: string | null;
  id_document_ref: string | null;
  restricted: boolean;
  restriction_note: string | null;
  status: string;
  valid_from: string;
  valid_until: string | null;
}

export interface ExtPickupEvent {
  id: string;
  session_id: string;
  student_id: string;
  student_name: string;
  picked_up_by_name: string;
  verification_method: string;
  id_last4: string | null;
  early_departure: boolean;
  occurred_at: string;
}

export interface ExtBillingRow {
  id: string;
  enrolment_id: string;
  programme_id: string;
  programme_title: string;
  student_id: string;
  student_name: string;
  m11_invoice_id: string | null;
  gross_paise: number;
  discount_paise: number;
  net_paise: number;
  concession_reason: string | null;
  billing_status: string;
  refund_reason: string | null;
  refund_requested_by: string | null;
}

export interface ExtSafeAccommodation {
  kind: string;
  instruction: string;
  effective_to: string | null;
}

export interface ExtAuditRow {
  id: string;
  occurred_at: string;
  action: string;
  actor_user_id: string;
  campus_id: string | null;
  student_id: string | null;
  ref_type: string | null;
  ref_id: string | null;
  meta: Record<string, unknown>;
}

export interface ExtFamilyOverview {
  published_programmes: ExtProgramme[];
  enrolments: ExtEnrolment[];
  upcoming_sessions: Array<{
    id: string;
    programme_id: string;
    programme_title: string;
    title: string;
    session_date: string;
    starts_at: string;
    ends_at: string;
    venue_label: string | null;
    status: string;
  }>;
}

export class ExtApiError extends Error {
  status: number;
  denied?: string;
  constructor(message: string, status: number, denied?: string) {
    super(message);
    this.status = status;
    this.denied = denied;
  }
}

/** Accepts the server list ({ authorisations }) or a bare array, and maps person_phone to phone. */
export function normalizePickups(raw: unknown): ExtPickupAuth[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === "object" && Array.isArray((raw as { authorisations?: unknown }).authorisations)
      ? (raw as { authorisations: unknown[] }).authorisations
      : [];
  return list.map((r) => {
    const row = (r ?? {}) as Record<string, unknown>;
    return {
      ...row,
      phone: (row.phone ?? row.person_phone ?? null) as string | null,
      id_document_ref: (row.id_document_ref ?? null) as string | null,
    } as unknown as ExtPickupAuth;
  });
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1/extended-day${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    cache: "no-store",
  });
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const obj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const denied = typeof obj.denied === "string" ? obj.denied : undefined;
    const msg =
      typeof obj.error === "string"
        ? obj.error
        : denied
          ? `Action blocked by safety/access policy: ${denied.replace(/_/g, " ")}`
          : `Request failed (${res.status})`;
    throw new ExtApiError(msg, res.status, denied);
  }
  return data as T;
}

function qs(params?: Record<string, string | undefined | null>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v != null && v !== "") sp.set(k, v);
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

export function makeIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 12)
      : `${Date.now().toString(36)}-${Math.floor(performance.now() * 1000).toString(36)}`;
  return `${prefix}-${rand}`;
}

export function formatInr(paise: number | string | null | undefined): string {
  const n = Number(paise ?? 0);
  if (!Number.isFinite(n)) return "₹0.00";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
  }).format(n / 100);
}

export function formatLabel(raw: string | null | undefined): string {
  if (!raw) return "—";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatTime(t: string | null | undefined): string {
  if (!t) return "—";
  return t.slice(0, 5);
}

export type ExtCheckoutResponse =
  | { attendance: ExtAttendanceRow; pickup_event: ExtPickupEvent }
  | ExtAttendanceRow;

export type ExtCheckoutOutcome =
  | { kind: "fresh_handover"; attendance: ExtAttendanceRow; pickupEvent: ExtPickupEvent }
  | { kind: "already_checked_out"; attendance: ExtAttendanceRow }
  | { kind: "unconfirmed"; reason: string };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

/**
 * S15: Never equate HTTP 201 alone with a fresh physical child handover.
 * `ext_checkout_v1` returns `{ attendance, pickup_event }` ONLY for a new handover,
 * and returns a bare `ExtAttendanceRow` (without `pickup_event`) when the student
 * was already checked out — even when called by a different or restricted guardian.
 */
export function classifyCheckoutOutcome(res: unknown): ExtCheckoutOutcome {
  if (!isRecord(res)) {
    return { kind: "unconfirmed", reason: "Empty or non-object checkout response." };
  }

  if ("pickup_event" in res || "attendance" in res) {
    const att = res.attendance;
    const ev = res.pickup_event;
    if (
      isRecord(att) &&
      isNonEmptyString(att.id) &&
      isNonEmptyString(att.checked_out_at) &&
      isRecord(ev) &&
      isNonEmptyString(ev.id) &&
      isNonEmptyString(ev.picked_up_by_name)
    ) {
      return {
        kind: "fresh_handover",
        attendance: att as unknown as ExtAttendanceRow,
        pickupEvent: ev as unknown as ExtPickupEvent,
      };
    }
    return {
      kind: "unconfirmed",
      reason: "Checkout response did not include a verified pickup event record.",
    };
  }

  if (isNonEmptyString(res.id) && isNonEmptyString(res.checked_out_at)) {
    return {
      kind: "already_checked_out",
      attendance: res as unknown as ExtAttendanceRow,
    };
  }

  return { kind: "unconfirmed", reason: "Unexpected checkout payload shape." };
}

export const extApi = {
  access: () => request<{ duties: ExtDuty[]; is_admin: boolean }>("/access"),
  dashboard: (campusId?: string) => request<ExtDashboard>(`/dashboard${qs({ campus_id: campusId })}`),
  listProgrammes: (filters?: { campus_id?: string; category?: string; status?: string }) =>
    request<ExtProgramme[]>(`/programmes${qs(filters)}`),
  saveProgramme: (payload: Record<string, unknown>) =>
    request<ExtProgramme>("/programmes", { method: "POST", body: JSON.stringify(payload) }),
  setProgrammeStatus: (id: string, status: string) =>
    request<ExtProgramme>(`/programmes/${id}/status`, { method: "POST", body: JSON.stringify({ status }) }),
  listClubLinks: () => request<{ clubs: ExtClubItem[]; links: ExtClubLink[] }>("/clubs"),
  saveClubLink: (payload: Record<string, unknown>) =>
    request<ExtClubLink>("/clubs", { method: "POST", body: JSON.stringify(payload) }),
  listEnrolments: (filters?: { programme_id?: string; status?: string }) =>
    request<ExtEnrolment[]>(`/enrolments${qs(filters)}`),
  enrol: (payload: Record<string, unknown>) =>
    request<ExtEnrolment>("/enrolments", { method: "POST", body: JSON.stringify(payload) }),
  decideEnrolment: (id: string, approve: boolean, reason?: string) =>
    request<ExtEnrolment>(`/enrolments/${id}/decide`, { method: "POST", body: JSON.stringify({ approve, reason }) }),
  promoteWaitlist: (id: string) =>
    request<ExtEnrolment>(`/enrolments/${id}/promote`, { method: "POST", body: JSON.stringify({}) }),
  transferEnrolment: (id: string, target_programme_id: string, reason?: string) =>
    request<ExtEnrolment>(`/enrolments/${id}/transfer`, {
      method: "POST",
      body: JSON.stringify({ target_programme_id, reason }),
    }),
  cancelEnrolment: (id: string, status: "cancelled" | "withdrawn", reason: string) =>
    request<ExtEnrolment>(`/enrolments/${id}/cancel`, {
      method: "POST",
      body: JSON.stringify({ status, reason }),
    }),
  listSessions: (filters?: { programme_id?: string; date?: string }) =>
    request<ExtSession[]>(`/sessions${qs(filters)}`),
  createSession: (payload: Record<string, unknown>) =>
    request<ExtSession>("/sessions", { method: "POST", body: JSON.stringify(payload) }),
  checkSupervision: (sessionId: string) =>
    request<ExtSupervisionCheck>(`/sessions/${sessionId}/supervision`),
  setSessionStatus: (sessionId: string, status: string, reason?: string) =>
    request<ExtSession>(`/sessions/${sessionId}/status`, {
      method: "POST",
      body: JSON.stringify({ status, reason }),
    }),
  listStaff: (filters?: { programme_id?: string }) =>
    request<ExtStaffAssignment[]>(`/staff${qs(filters)}`),
  assignStaff: (payload: Record<string, unknown>) =>
    request<ExtStaffAssignment>("/staff", { method: "POST", body: JSON.stringify(payload) }),
  endStaff: (id: string) => request<ExtStaffAssignment>(`/staff/${id}`, { method: "DELETE" }),
  listDuties: () => request<ExtDuty[]>("/duties"),
  assignDuty: (payload: { user_id: string; role: string; campus_id?: string | null }) =>
    request<ExtDuty>("/duties", { method: "POST", body: JSON.stringify(payload) }),
  endDuty: (id: string) => request<ExtDuty>(`/duties/${id}`, { method: "DELETE" }),
  listAttendance: (filters?: { session_id?: string; programme_id?: string }) =>
    request<ExtAttendanceRow[]>(`/attendance${qs(filters)}`),
  markAttendance: (payload: Record<string, unknown>) =>
    request<ExtAttendanceRow>("/attendance", { method: "POST", body: JSON.stringify(payload) }),
  correctAttendance: (id: string, status: string, reason: string) =>
    request<ExtAttendanceRow>(`/attendance/${id}/correct`, {
      method: "POST",
      body: JSON.stringify({ status, reason }),
    }),
  checkIn: (payload: Record<string, unknown>) =>
    request<ExtAttendanceRow>("/checkin", { method: "POST", body: JSON.stringify(payload) }),
  checkOut: (payload: Record<string, unknown>) =>
    request<ExtCheckoutResponse>("/checkout", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  // The server answers { authorisations: [...], m4_guardians: [...] } (and uses person_phone).
  listPickups: async (filters?: { student_id?: string }): Promise<ExtPickupAuth[]> =>
    normalizePickups(await request<unknown>(`/pickups${qs(filters)}`)),
  savePickup: (payload: Record<string, unknown>) =>
    request<ExtPickupAuth>("/pickups", { method: "POST", body: JSON.stringify(payload) }),
  revokePickup: (id: string) =>
    request<ExtPickupAuth>(`/pickups/${id}/revoke`, { method: "POST", body: JSON.stringify({}) }),
  listPickupEvents: (filters?: { student_id?: string }) =>
    request<ExtPickupEvent[]>(`/pickups/events${qs(filters)}`),
  safeAccommodations: (studentId: string) =>
    request<ExtSafeAccommodation[]>(`/students/${studentId}/safe-accommodations`),
  listBilling: () => request<ExtBillingRow[]>("/billing"),
  createBilling: (payload: Record<string, unknown>) =>
    request<ExtBillingRow>("/billing", { method: "POST", body: JSON.stringify(payload) }),
  requestRefund: (id: string, reason: string) =>
    request<ExtBillingRow>(`/billing/${id}/refund-request`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  decideRefund: (id: string, approve: boolean) =>
    request<ExtBillingRow>(`/billing/${id}/refund-decide`, {
      method: "POST",
      body: JSON.stringify({ approve }),
    }),
  notifyProgramme: (payload: Record<string, unknown>) =>
    request<{ id: string; delivery_status: string; queued_recipients: number }>("/notifications", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  report: (kind: "participation" | "attendance" | "billing") =>
    request<Record<string, unknown>[]>(`/reports?kind=${kind}`),
  listAudit: (limit = 50) => request<ExtAuditRow[]>(`/audit?limit=${limit}`),
  portalOverview: () => request<ExtFamilyOverview>("/portal"),
};
