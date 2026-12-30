export const EVENT_TYPES = [
  "sports_day",
  "annual_function",
  "competition",
  "exhibition",
  "club_activity",
  "inter_school",
  "academic",
  "cultural",
  "ceremony",
  "field_trip",
  "workshop",
  "other",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export const EVENT_CATEGORIES = [
  "academic",
  "cultural",
  "sports",
  "arts",
  "competition",
  "ceremony",
  "field_trip",
  "workshop",
  "community",
  "other",
] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];

export const EVENT_CALENDAR_TYPES = ["academic", "cultural"] as const;
export type EventCalendarType = (typeof EVENT_CALENDAR_TYPES)[number];

export const EVENT_STATUSES = ["planned", "registration_open", "completed", "cancelled"] as const;
export type EventStatus = (typeof EVENT_STATUSES)[number];

export const EVENT_VISIBILITIES = ["school", "eligible", "staff"] as const;
export type EventVisibility = (typeof EVENT_VISIBILITIES)[number];

export const EVENT_POSITIONS = ["participant", "first", "second", "third", "special_mention"] as const;
export type EventPosition = (typeof EVENT_POSITIONS)[number];

export const REMINDER_DAY_OPTIONS = [0, 1, 2, 3, 5, 7, 14, 30] as const;

export const RESOURCE_KINDS = [
  "room",
  "equipment",
  "library",
  "transport",
  "refreshment",
  "staff_support",
  "other",
] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

export const BUDGET_CATEGORIES = [
  "venue",
  "equipment",
  "printing",
  "refreshment",
  "prizes",
  "transport",
  "honorarium",
  "other",
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const CLUB_CATEGORIES = ["sports", "arts", "stem", "debate", "music", "community", "other"] as const;
export type ClubCategory = (typeof CLUB_CATEGORIES)[number];

export const HOUSE_ROLES = ["member", "prefect", "vice_captain", "captain"] as const;
export type HouseRole = (typeof HOUSE_ROLES)[number];

export interface EventsApiIssue {
  path: string;
  message: string;
}

export class EventsApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues?: EventsApiIssue[];

  constructor(status: number, code: string, message: string, issues?: EventsApiIssue[]) {
    super(message);
    this.name = "EventsApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export function friendlyEventsError(status: number, code: string, message?: string): string {
  if (code === "event_capacity_reached") {
    return message || "This event has reached full capacity and waitlist is not available.";
  }
  if (code === "guardian_consent_required") {
    return message || "Guardian consent must be granted before this student can be registered.";
  }
  if (code === "event_eligibility_failed") {
    return message || "This participant does not meet the event's campus or class eligibility rules.";
  }
  if (code === "module_adapter_unavailable" || status === 503) {
    return message || "The required companion module adapter (e.g., M25 certificates or M11 fees) is not configured.";
  }
  if (status === 403) {
    return message || "You do not have permission for this events action in your current role.";
  }
  if (status === 404) {
    return message || "Event or record not found within your campus and visibility scope.";
  }
  if (status === 409) {
    return message || "Conflict detected (stale version, room double-booking, unsafe room, or duplicate). Reload and retry.";
  }
  if (status === 422 || status === 400) {
    return message || "Please check the required fields, dates, and UUID formats.";
  }
  return message || "Unable to complete the events request right now.";
}

export function generateIdempotencyKey(prefix: string): string {
  const safe = prefix.replace(/[^a-z0-9_-]/gi, "").slice(0, 22) || "ev";
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${safe}-${rand}`.slice(0, 96);
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

export function formatPaiseInr(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || Number.isNaN(paise)) return "₹0.00";
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(paise / 100);
}

export function rupeesToPaise(input: string | number): number {
  const num = typeof input === "number" ? input : Number(String(input).replace(/,/g, "").trim());
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  return [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.map(escapeCsvCell).join(","))].join("\r\n");
}

export function downloadCsv(filename: string, headers: readonly string[], rows: readonly (readonly unknown[])[]): void {
  const blob = new Blob([buildCsv(headers, rows)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Calendar helper: builds a 42-cell (6-week) grid starting Sunday for a given year/month (0-indexed month). */
export function buildMonthGrid(year: number, monthIndex: number): Array<{ dateYmd: string; day: number; inMonth: boolean }> {
  const first = new Date(Date.UTC(year, monthIndex, 1));
  const startOffset = first.getUTCDay();
  const startDate = new Date(Date.UTC(year, monthIndex, 1 - startOffset));
  const cells: Array<{ dateYmd: string; day: number; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i += 1) {
    const d = new Date(startDate.getTime() + i * 86_400_000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, "0");
    const dayNum = d.getUTCDate();
    const dd = String(dayNum).padStart(2, "0");
    cells.push({
      dateYmd: `${y}-${m}-${dd}`,
      day: dayNum,
      inMonth: d.getUTCMonth() === monthIndex,
    });
  }
  return cells;
}

export function eventSpansDate(ev: { starts_on: string; ends_on: string }, dateYmd: string): boolean {
  return ev.starts_on <= dateYmd && ev.ends_on >= dateYmd;
}

function buildQuery(params?: Record<string, string | number | boolean | undefined | null>): string {
  if (!params) return "";
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      qs.set(k, String(v).trim());
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  if (!res.ok) {
    const code = typeof parsed.error === "string" ? parsed.error : `http_${res.status}`;
    const issues = Array.isArray(parsed.issues) ? (parsed.issues as EventsApiIssue[]) : undefined;
    const rawMsg =
      typeof parsed.message === "string"
        ? parsed.message
        : issues && issues.length > 0
          ? issues.map((i) => `${i.path ? `${i.path}: ` : ""}${i.message}`).join("; ")
          : undefined;
    throw new EventsApiError(res.status, code, friendlyEventsError(res.status, code, rawMsg), issues);
  }

  return parsed as T;
}

/* ---------------- Typed Domain Contracts (Aligned with M24 SQL RPCs) ---------------- */

export interface SchoolEvent {
  id: string;
  tenant_id?: string;
  academic_session_id: string;
  campus_id?: string | null;
  title: string;
  event_type: EventType;
  calendar_type: EventCalendarType;
  category: EventCategory;
  description?: string | null;
  starts_on: string;
  ends_on: string;
  starts_at?: string | null;
  ends_at?: string | null;
  venue?: string | null;
  organizer_staff_id?: string | null;
  coordinator_staff_id?: string | null;
  visibility?: EventVisibility;
  status: EventStatus;
  approval_status: "pending" | "approved" | "rejected";
  budget_status?: "none" | "draft" | "submitted" | "approved" | "rejected";
  max_participants?: number | null;
  waitlist_enabled?: boolean;
  fee_amount_paise?: number;
  requires_guardian_consent?: boolean;
  reminder_days?: number[];
  schedule_version?: number;
  version?: number;
  access?: "manage" | "staff" | "family";
  registered?: number;
  waitlisted?: number;
  created_at?: string;
}

export interface EventParticipation {
  id: string;
  event_id: string;
  student_id?: string | null;
  staff_id?: string | null;
  participant_type?: string;
  house_id?: string | null;
  club_id?: string | null;
  role_or_category?: string | null;
  status: string;
  waitlist_position?: number | null;
  consent_status?: string | null;
  fee_status?: string | null;
  checked_in_at?: string | null;
  position_awarded?: EventPosition | null;
  remarks?: string | null;
  created_at?: string;
}

export interface EventResource {
  id: string;
  event_id: string;
  kind: ResourceKind;
  label: string;
  quantity: number;
  facility_location_id?: string | null;
  library_book_id?: string | null;
  status: "requested" | "confirmed" | "rejected" | "released" | "needs_review";
  note?: string | null;
  version: number;
}

export interface EventBudgetLine {
  id: string;
  category: BudgetCategory;
  description?: string | null;
  planned_paise: number;
  actual_paise?: number | null;
  variance_paise?: number | null;
}

export interface EventBudgetResponse {
  budget_status: "none" | "draft" | "submitted" | "approved" | "rejected";
  lines: EventBudgetLine[];
  planned_paise: number;
  actual_paise: number;
  fee_income_paise: number;
}

export interface EventSupportRequest {
  id: string;
  kind: "facilities" | "medical";
  status: "delivered" | "not_delivered";
  delivered_ref?: string | null;
  detail?: string | null;
  note?: string | null;
  created_at?: string;
}

export interface EventGuest {
  id: string;
  full_name: string;
  organisation?: string | null;
  status: string;
  reception_status: "created" | "not_delivered";
  reception_visit_id?: string | null;
  reception_detail?: string | null;
}

export interface EventAnalyticsResponse {
  total_events: number;
  total_participants: number;
  checked_in: number;
  capacity_utilization: number | null;
  attendance_rate: number;
  trends: Array<{ month: string; events: number; registrations: number; checked_in: number }>;
  by_calendar: Record<string, number>;
  by_category: Record<string, number>;
}

export interface EventReportResponse {
  event?: SchoolEvent;
  summary?: {
    total_participants?: number;
    registered?: number;
    waitlisted?: number;
    checked_in?: number;
    cancelled?: number;
  };
  participants: EventParticipation[];
  participants_truncated?: boolean;
}

export interface EventAuditEntry {
  id: string;
  event_id: string;
  title?: string;
  campus_id?: string | null;
  participant_id?: string | null;
  action: string;
  actor_id?: string | null;
  actor_role?: string | null;
  created_at: string;
}

export interface SchoolClub {
  id: string;
  name: string;
  category: ClubCategory;
  faculty_advisor_staff_id?: string | null;
  max_members?: number | null;
  is_active: boolean;
}

export interface SchoolHouse {
  id: string;
  name: string;
  color_hex: string;
  motto?: string | null;
  house_master_staff_id?: string | null;
}

export interface HouseStanding {
  rank: number;
  house_id: string;
  name: string;
  color_hex: string;
  total_points: number;
  entries_count: number;
}

export interface HousePointRow {
  id: string;
  academic_session_id: string;
  house_id: string;
  student_id?: string | null;
  event_id?: string | null;
  points: number;
  reason: string;
  awarded_at?: string;
}

/* ---------------- API Client (All 24 M24 Routes) ---------------- */

export const eventsApi = {
  events: {
    list: (q?: {
      academic_session_id?: string;
      status?: string;
      approval_status?: string;
      calendar_type?: string;
      category?: string;
      campus_id?: string;
      from?: string;
      to?: string;
    }) => request<{ items: SchoolEvent[] }>(`/api/v1/activities/events${buildQuery(q)}`),
    get: (id: string) => request<SchoolEvent>(`/api/v1/activities/events/${encodeURIComponent(id)}`),
    create: (body: Record<string, unknown>) =>
      request<SchoolEvent>("/api/v1/activities/events", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Record<string, unknown>) =>
      request<SchoolEvent>(`/api/v1/activities/events/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
    cancel: (id: string, reason: string) =>
      request<SchoolEvent>(`/api/v1/activities/events/${encodeURIComponent(id)}`, {
        method: "DELETE",
        body: JSON.stringify({ reason }),
      }),
    decideApproval: (id: string, body: { decision: "approved" | "rejected"; comments?: string }) =>
      request<SchoolEvent>(`/api/v1/activities/events/${encodeURIComponent(id)}/approval`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    setStatus: (id: string, status: "registration_open" | "completed") =>
      request<SchoolEvent>(`/api/v1/activities/events/${encodeURIComponent(id)}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      }),
    history: (id: string) =>
      request<{ history: Array<Record<string, unknown>>; approvals: Array<Record<string, unknown>> }>(
        `/api/v1/activities/events/${encodeURIComponent(id)}/history`,
      ),
    report: (id: string) => request<EventReportResponse>(`/api/v1/activities/events/${encodeURIComponent(id)}/report`),
    analytics: (q?: { from?: string; to?: string }) =>
      request<EventAnalyticsResponse>(`/api/v1/activities/events/analytics${buildQuery(q)}`),
    runReminders: (on?: string) =>
      request<{ on: string; events: number; reminders_sent: number }>("/api/v1/activities/events/reminders", {
        method: "POST",
        body: JSON.stringify(on ? { on } : {}),
      }),
    audit: (q?: { event_id?: string; actor_id?: string; action?: string; from?: string; to?: string; limit?: number; offset?: number }) =>
      request<{ items: EventAuditEntry[]; limit: number; offset: number }>(`/api/v1/activities/events/audit${buildQuery(q)}`),
  },

  participations: {
    list: (eventId: string, q?: { limit?: number; offset?: number }) =>
      request<{
        items: EventParticipation[];
        summary: { total_participants: number; by_position: Record<string, number>; by_house: Record<string, number> };
        pagination: { limit: number; offset: number; total: number; has_more: boolean };
      }>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/participations${buildQuery(q)}`),
    record: (eventId: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/participations`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    cancel: (eventId: string, participationId: string) =>
      request<Record<string, unknown>>(
        `/api/v1/activities/events/${encodeURIComponent(eventId)}/participations/${encodeURIComponent(participationId)}`,
        { method: "DELETE" },
      ),
    checkIn: (eventId: string, participationId: string, present: boolean) =>
      request<Record<string, unknown>>(
        `/api/v1/activities/events/${encodeURIComponent(eventId)}/participations/${encodeURIComponent(participationId)}/check-in`,
        { method: "POST", body: JSON.stringify({ present }) },
      ),
    consent: (eventId: string, body: { student_id: string; action: "granted" | "revoked" }) =>
      request<Record<string, unknown>>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/consents`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    requestCertificate: (eventId: string, participationId: string) =>
      request<Record<string, unknown>>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/certificates`, {
        method: "POST",
        body: JSON.stringify({ participation_id: participationId }),
      }),
  },

  resources: {
    list: (eventId: string) =>
      request<{ items: EventResource[] }>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/resources`),
    save: (eventId: string, body: Record<string, unknown>) =>
      request<EventResource>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/resources`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    decide: (eventId: string, resourceId: string, body: { decision: "confirm" | "reject" | "release"; note?: string }) =>
      request<EventResource & { replay?: boolean }>(
        `/api/v1/activities/events/${encodeURIComponent(eventId)}/resources/${encodeURIComponent(resourceId)}`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  budget: {
    get: (eventId: string) =>
      request<EventBudgetResponse>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/budget`),
    saveLine: (eventId: string, body: Record<string, unknown>) =>
      request<EventBudgetLine>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/budget`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    decide: (eventId: string, body: { action: "submit" | "approve" | "reject"; note?: string }) =>
      request<{ budget_status: string; replay?: boolean }>(`/api/v1/activities/events/${encodeURIComponent(eventId)}/budget`, {
        method: "PUT",
        body: JSON.stringify(body),
      }),
  },

  coordination: {
    listSupportAndGuests: (eventId: string) =>
      request<{ support: EventSupportRequest[]; guests: EventGuest[] }>(
        `/api/v1/activities/events/${encodeURIComponent(eventId)}/support`,
      ),
    requestSupport: (eventId: string, body: Record<string, unknown>) =>
      request<EventSupportRequest & { replay?: boolean }>(
        `/api/v1/activities/events/${encodeURIComponent(eventId)}/support`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    inviteGuest: (eventId: string, body: Record<string, unknown>) =>
      request<EventGuest & { replay?: boolean }>(
        `/api/v1/activities/events/${encodeURIComponent(eventId)}/guests`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  clubs: {
    list: (q?: { category?: string; active_only?: boolean }) =>
      request<{ items: SchoolClub[] }>(`/api/v1/activities/clubs${buildQuery(q)}`),
    create: (body: Record<string, unknown>) =>
      request<SchoolClub>("/api/v1/activities/clubs", { method: "POST", body: JSON.stringify(body) }),
  },

  houses: {
    list: () => request<{ items: SchoolHouse[] }>("/api/v1/activities/houses"),
    create: (body: Record<string, unknown>) =>
      request<SchoolHouse>("/api/v1/activities/houses", { method: "POST", body: JSON.stringify(body) }),
    assignMember: (houseId: string, body: { academic_session_id: string; student_id: string; role: HouseRole }) =>
      request<Record<string, unknown>>(`/api/v1/activities/houses/${encodeURIComponent(houseId)}/members`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    points: (q?: { academic_session_id?: string; house_id?: string }) =>
      request<{ items: HousePointRow[] }>(`/api/v1/activities/houses/points${buildQuery(q)}`),
    awardPoints: (body: Record<string, unknown>) =>
      request<HousePointRow>("/api/v1/activities/houses/points", { method: "POST", body: JSON.stringify(body) }),
    leaderboard: (q?: { academic_session_id?: string }) =>
      request<{ standings: HouseStanding[] }>(`/api/v1/activities/houses/leaderboard${buildQuery(q)}`),
  },
};
