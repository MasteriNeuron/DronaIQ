export const HDK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type HdkPriority = (typeof HDK_PRIORITIES)[number];

export const HDK_DUTY_ROLES = [
  "helpdesk_admin",
  "service_manager",
  "campus_manager",
  "queue_manager",
  "agent",
  "specialist",
  "auditor",
  "document_reviewer",
] as const;
export type HdkDutyRole = (typeof HDK_DUTY_ROLES)[number];

export const HDK_FAMILIES = [
  "it",
  "facilities",
  "transport",
  "administration",
  "library",
  "finance",
  "hr",
  "academic",
  "cafeteria_hostel",
  "general",
] as const;
export type HdkFamily = (typeof HDK_FAMILIES)[number];

export const HDK_REQUESTERS = ["staff", "guardian", "student"] as const;
export type HdkRequesterKind = (typeof HDK_REQUESTERS)[number];

export const HDK_RESOLUTION_CODES = [
  "fixed",
  "provided",
  "workaround",
  "not_reproducible",
  "no_response",
  "out_of_scope",
  "other",
] as const;
export type HdkResolutionCode = (typeof HDK_RESOLUTION_CODES)[number];

export const HDK_TICKET_STATUSES = [
  "new",
  "submitted",
  "acknowledged",
  "triaged",
  "assigned",
  "in_progress",
  "awaiting_requester",
  "awaiting_third_party",
  "resolved",
  "closed",
  "reopened",
  "cancelled",
] as const;
export type HdkTicketStatus = (typeof HDK_TICKET_STATUSES)[number];

export const HDK_REPORT_KINDS = [
  "volume",
  "open",
  "unassigned",
  "sla_response",
  "sla_resolution",
  "breached",
  "escalations",
  "resolution_time",
  "reopened",
  "queue_workload",
  "agent_workload",
  "satisfaction",
  "service_performance",
  "trends",
] as const;
export type HdkReportKind = (typeof HDK_REPORT_KINDS)[number];

export const HDK_REF_MODULES = ["M15", "M17", "M23", "M36", "M37"] as const;
export type HdkRefModule = (typeof HDK_REF_MODULES)[number];

export const HDK_REF_TYPES = [
  "fac_request",
  "fac_location",
  "itm_asset",
  "itm_ticket",
  "vendor",
  "fixed_asset",
  "transport_route",
  "cmp_obligation",
  "cmp_finding",
] as const;
export type HdkRefType = (typeof HDK_REF_TYPES)[number];

export interface HdkDuty {
  id?: string;
  user_id?: string;
  role: HdkDutyRole;
  campus_id: string | null;
  status?: string;
  created_at?: string;
}

export interface HdkMyDuties {
  requester_kind: HdkRequesterKind | null;
  duties: Array<{ role: HdkDutyRole; campus_id: string | null }>;
  teams: Array<{ team_id: string; role: "lead" | "member"; available: boolean }>;
}

export interface HdkDashboard {
  requester_kind: HdkRequesterKind;
  mine: {
    open: number;
    awaiting_my_reply: number;
    resolved_last_30_days: number;
  };
  work: {
    assigned_to_me: number;
    unassigned: number;
    unrouted: number;
    at_risk: number;
    breached: number;
    escalated: number;
    pending_approvals: number;
  } | null;
}

export interface HdkCategory {
  id: string;
  code: string;
  name: string;
  family: HdkFamily;
  parent_id?: string | null;
  status: "active" | "retired";
}

export interface HdkHoliday {
  day: string;
  label: string;
}

export interface HdkCalendar {
  id: string;
  name: string;
  campus_id?: string | null;
  work_days: number[];
  start_min: number;
  end_min: number;
  is_default: boolean;
  status: "active" | "retired";
  holidays?: HdkHoliday[];
}

export interface HdkSlaTarget {
  priority: HdkPriority;
  first_response_min: number;
  resolution_min: number;
  at_risk_pct?: number;
}

export interface HdkSlaPolicy {
  id: string;
  name: string;
  calendar_id?: string | null;
  pause_third_party: boolean;
  status: "active" | "retired";
  targets?: HdkSlaTarget[];
}

export interface HdkTeam {
  id: string;
  name: string;
  department?: string | null;
  campus_id?: string | null;
  status: "active" | "retired";
  members?: Array<{ user_id: string; role: "lead" | "member"; available: boolean; status?: string }>;
}

export interface HdkQueue {
  id: string;
  name: string;
  team_id: string;
  campus_id?: string | null;
  assign_mode: "manual" | "least_loaded";
  max_open_per_agent?: number | null;
  status: "active" | "retired";
}

export interface HdkFormField {
  key: string;
  label: string;
  type: "text" | "longtext" | "number" | "date" | "select" | "boolean";
  required?: boolean;
  options?: string[];
  max_length?: number;
  min?: number;
  max?: number;
  help?: string;
}

export interface HdkService {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  category_id: string;
  department?: string | null;
  queue_id: string;
  form_schema?: HdkFormField[];
  required_info?: string | null;
  default_priority: HdkPriority;
  sla_policy_id?: string | null;
  approval_required: boolean;
  eligible: HdkRequesterKind[];
  visible: boolean;
  status: "active" | "retired";
  version?: number;
  campus_ids?: string[];
}

export interface HdkSlaState {
  first_response?: "on_track" | "at_risk" | "breached" | "paused" | "met" | null;
  resolution?: "on_track" | "at_risk" | "breached" | "paused" | "met" | null;
  fr_due?: string | null;
  res_due?: string | null;
  paused?: boolean;
}

export interface HdkTicket {
  id: string;
  ticket_no: string;
  campus_id: string;
  service_id?: string | null;
  category_id?: string | null;
  subject: string;
  description?: string | null;
  form_data?: Record<string, string | number | boolean> | null;
  request_type?: "incident" | "request" | "question" | "change";
  urgency?: "low" | "medium" | "high";
  priority?: HdkPriority;
  status: HdkTicketStatus;
  source?: "portal" | "staff_entered" | "phone" | "walk_in";
  requester_user_id?: string;
  requester_kind?: HdkRequesterKind;
  affected_student_id?: string | null;
  queue_id?: string | null;
  department?: string | null;
  assigned_to?: string | null;
  assigned?: boolean;
  escalation_level?: number;
  approval_status?: string | null;
  resolution_code?: HdkResolutionCode | null;
  resolution_summary?: string | null;
  resolved_at?: string | null;
  closed_at?: string | null;
  duplicate_of?: string | null;
  reopen_count?: number;
  version: number;
  created_at?: string;
  updated_at?: string;
  fr_due?: string | null;
  res_due?: string | null;
  fr_result?: string | null;
  res_result?: string | null;
  sla?: HdkSlaState | null;
}

export interface HdkTicketDetail {
  ticket: HdkTicket;
  timeline: Array<{
    kind: string;
    at: string;
    from?: string | null;
    to?: string | null;
    actor?: string | null;
    visibility?: string | null;
    meta?: Record<string, unknown> | null;
  }>;
  messages: Array<{
    id: string;
    kind: "reply" | "requester_reply" | "internal_note" | "handover" | "clarification";
    visibility: "requester" | "internal";
    author?: string | null;
    is_mine?: boolean;
    body: string;
    at: string;
  }>;
  approval?: { id: string; status: string; reason?: string | null; decided_at?: string | null } | null;
  rating?: { rating: number; comment?: string | null } | null;
  assignments?: Array<{ from?: string | null; to?: string | null; by?: string | null; mode?: string; reason?: string | null; at: string }>;
  escalations?: Array<{ level: number; cause: string; by?: string | null; reason?: string | null; at: string }>;
  sla_events?: Array<{ kind: string; before_due?: string | null; after_due?: string | null; by?: string | null; reason?: string | null; at: string }>;
}

export interface HdkAttachment {
  id: string;
  document_id: string;
  visibility: "requester" | "internal";
  classification: "attachment" | "evidence" | "resolution" | "restricted";
  note?: string | null;
  uploaded_by?: string | null;
  created_at?: string;
}

export interface HdkApproval {
  id: string;
  ticket_id: string;
  ticket_no?: string;
  campus_id?: string;
  subject?: string;
  status: "pending" | "approved" | "rejected";
  requested_by?: string;
  reason?: string | null;
  decided_by?: string | null;
  decision_reason?: string | null;
  decided_at?: string | null;
  created_at?: string;
}

export interface HdkRef {
  id: string;
  ticket_id?: string;
  module: HdkRefModule;
  ref_type: HdkRefType;
  ref_id: string;
  relation: "related" | "routed_to" | "originated_from" | "caused_by";
  external_status?: string | null;
  back_ref_status?: "matches" | "not_set" | "other_ticket" | null;
  created_at?: string;
}

export interface HdkSlaOverviewRow {
  id: string;
  ticket_no: string;
  subject: string;
  status: HdkTicketStatus;
  priority: HdkPriority;
  campus_id: string;
  queue_id?: string | null;
  assigned_to?: string | null;
  escalation_level: number;
  sla: HdkSlaState;
}

export interface HdkEscalationRow {
  ticket_id: string;
  ticket_no: string;
  campus_id: string;
  subject: string;
  level: number;
  cause: string;
  by?: string | null;
  reason?: string | null;
  notified: number;
  at: string;
}

export interface HdkArticle {
  id: string;
  title: string;
  body?: string;
  kind: "faq" | "guide" | "troubleshooting";
  audience: "requester" | "staff";
  category_id?: string | null;
  service_id?: string | null;
  tags?: string[];
  status: "draft" | "in_review" | "published" | "archived";
  version?: number;
  author_user_id?: string | null;
  published_at?: string | null;
  updated_at?: string | null;
  versions?: Array<{ version: number; title: string; published_at?: string | null; created_at?: string }>;
  documents?: Array<{ document_id: string; created_at?: string }>;
}

export interface HdkReportResponse {
  kind: HdkReportKind;
  contains_ticket_text: false;
  from?: string;
  to?: string;
  rows: Array<Record<string, unknown>>;
}

export interface HdkAuditEntry {
  id?: string;
  occurred_at?: string;
  created_at?: string;
  action: string;
  actor_user_id?: string | null;
  campus_id?: string | null;
  ref_type?: string | null;
  ref_id?: string | null;
  meta?: Record<string, unknown> | null;
}

export interface HdkCapabilities {
  roles: HdkDutyRole[];
  requesterKind: HdkRequesterKind | null;
  hasAnyDuty: boolean;
  isHelpdeskAdmin: boolean;
  canViewAllInScope: boolean;
  canViewQueue: boolean;
  canWorkTickets: boolean;
  canTriageAndRaiseOnBehalf: boolean;
  canAssignAndEscalate: boolean;
  canManageCatalogueAndSla: boolean;
  canManageTeamsAndQueues: boolean;
  canApprove: boolean;
  canViewReports: boolean;
  canExportReports: boolean;
  canWriteArticles: boolean;
  canPublishArticles: boolean;
  canViewAuditTrail: boolean;
  canOpenRestrictedAttachments: boolean;
}

/**
 * Derive UI capabilities strictly from active M38 duties (`GET /api/v1/helpdesk/duties/me`).
 * Zero implicit access for principal, administrator, or teacher roles.
 */
export function deriveHdkCapabilities(me: HdkMyDuties | null | undefined): HdkCapabilities {
  const roles = Array.from(new Set((me?.duties ?? []).map((d) => d.role)));
  const has = (...allowed: HdkDutyRole[]) => allowed.some((r) => roles.includes(r));

  return {
    roles,
    requesterKind: me?.requester_kind ?? null,
    hasAnyDuty: roles.length > 0,
    isHelpdeskAdmin: has("helpdesk_admin"),
    canViewAllInScope: has("helpdesk_admin", "service_manager", "campus_manager", "auditor"),
    canViewQueue: has("helpdesk_admin", "service_manager", "campus_manager", "queue_manager", "agent"),
    canWorkTickets: has("helpdesk_admin", "service_manager", "campus_manager", "queue_manager", "agent", "specialist"),
    canTriageAndRaiseOnBehalf: has("helpdesk_admin", "service_manager", "campus_manager", "queue_manager", "agent"),
    canAssignAndEscalate: has("helpdesk_admin", "service_manager", "campus_manager", "queue_manager"),
    canManageCatalogueAndSla: has("helpdesk_admin", "service_manager"),
    canManageTeamsAndQueues: has("helpdesk_admin", "service_manager", "campus_manager", "queue_manager"),
    canApprove: has("helpdesk_admin", "service_manager", "campus_manager"),
    canViewReports: has("helpdesk_admin", "service_manager", "campus_manager", "queue_manager", "auditor"),
    canExportReports: has("helpdesk_admin", "service_manager"),
    canWriteArticles: has("helpdesk_admin", "service_manager", "campus_manager", "queue_manager", "agent", "specialist"),
    canPublishArticles: has("helpdesk_admin", "service_manager"),
    canViewAuditTrail: has("helpdesk_admin", "auditor"),
    canOpenRestrictedAttachments: has("helpdesk_admin", "document_reviewer"),
  };
}

export class HdkApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Remove undefined / empty-string keys so strict M38 Zod schemas never reject with 422. */
export function cleanStrictPayload<T extends Record<string, unknown>>(raw: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === "") continue;
    out[k] = v;
  }
  return out;
}

export function makeHdkIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 14)
      : `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  return `${prefix}-${rand}`;
}

/** Neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR) before CSV export. */
export function csvSafeCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toFormulaSafeCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(csvSafeCell).join(",");
  const bodyLines = rows.map((row) => row.map(csvSafeCell).join(","));
  return [headerLine, ...bodyLines].join("\r\n");
}

/** Validate declarative request-form values safely (data-only; no scripts/HTML/SQL). */
export function validateDeclarativeFormData(
  schema: HdkFormField[] | undefined,
  values: Record<string, string | number | boolean>,
): string | null {
  if (!schema || schema.length === 0) return null;
  for (const field of schema) {
    const val = values[field.key];
    const empty = val === undefined || val === "" || val === null;
    if (field.required && empty) {
      return `"${field.label}" is required.`;
    }
    if (empty) continue;
    if ((field.type === "text" || field.type === "longtext") && typeof val === "string") {
      if (field.max_length && val.length > field.max_length) {
        return `"${field.label}" must be at most ${field.max_length} characters.`;
      }
    }
    if (field.type === "number") {
      const n = Number(val);
      if (Number.isNaN(n)) return `"${field.label}" must be a number.`;
      if (field.min !== undefined && n < field.min) return `"${field.label}" must be at least ${field.min}.`;
      if (field.max !== undefined && n > field.max) return `"${field.label}" must be at most ${field.max}.`;
    }
    if (field.type === "select" && field.options && !field.options.includes(String(val))) {
      return `"${field.label}" must be one of the configured options.`;
    }
  }
  return null;
}

export function formatLabel(raw: string | null | undefined): string {
  if (!raw) return "—";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatShortId(id: string | null | undefined): string {
  if (!id) return "—";
  return id.length > 10 ? `${id.slice(0, 8)}…` : id;
}

export function formatDateTime(ts: string | null | undefined): string {
  if (!ts) return "—";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts;
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export function formatMinutes(mins: number | null | undefined): string {
  if (mins === null || mins === undefined || Number.isNaN(mins)) return "—";
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

export function formatClockMinute(minOfDay: number): string {
  const h = Math.floor(minOfDay / 60);
  const m = minOfDay % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function qs(params?: Record<string, string | number | boolean | undefined | null>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1/helpdesk${path}`, {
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
    const errObj = (obj.error && typeof obj.error === "object" ? obj.error : null) as Record<string, unknown> | null;
    const rawMsg =
      typeof obj.error === "string"
        ? obj.error
        : typeof obj.message === "string"
          ? obj.message
          : typeof errObj?.message === "string"
            ? errObj.message
            : null;

    let msg: string;
    if (res.status === 403) {
      msg = "Not permitted for your current helpdesk duty, campus scope, or separation-of-duties policy.";
    } else if (res.status === 404) {
      msg = "Record not found or outside your permitted scope.";
    } else if (res.status === 409) {
      msg = rawMsg ?? "This record was modified by another action (version conflict). Reload and retry.";
    } else if (res.status === 422 && rawMsg && /safeguarding|medical|secret|password/i.test(rawMsg)) {
      msg =
        "This text cannot be submitted through the general helpdesk. Please use the dedicated Safeguarding (M34) or Medical (M22) channel and never include passwords or keys.";
    } else {
      msg = rawMsg ?? `Request failed (${res.status})`;
    }
    throw new HdkApiError(msg, res.status, typeof obj.code === "string" ? obj.code : undefined);
  }
  return data as T;
}

export const hdkApi = {
  // Duties & Dashboard
  myDuties: () => request<HdkMyDuties>("/duties/me"),
  duties: () => request<HdkDuty[]>("/duties"),
  assignDuty: (body: { user_id: string; role: HdkDutyRole; campus_id?: string | null }) =>
    request<HdkDuty>("/duties", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  endDuty: (id: string) => request<HdkDuty>(`/duties/${id}`, { method: "DELETE" }),
  dashboard: () => request<HdkDashboard>("/dashboard"),

  // Categories
  categories: () => request<HdkCategory[]>("/categories"),
  createCategory: (body: Record<string, unknown>) =>
    request<HdkCategory>("/categories", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  updateCategory: (id: string, body: Record<string, unknown>) =>
    request<HdkCategory>(`/categories/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Calendars & SLA Policies
  calendars: () => request<HdkCalendar[]>("/calendars"),
  createCalendar: (body: Record<string, unknown>) =>
    request<HdkCalendar>("/calendars", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  updateCalendar: (id: string, body: Record<string, unknown>) =>
    request<HdkCalendar>(`/calendars/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  slaPolicies: () => request<HdkSlaPolicy[]>("/sla-policies"),
  createSlaPolicy: (body: Record<string, unknown>) =>
    request<HdkSlaPolicy>("/sla-policies", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  updateSlaPolicy: (id: string, body: Record<string, unknown>) =>
    request<HdkSlaPolicy>(`/sla-policies/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  slaOverview: (q?: { state?: "at_risk" | "breached" | "paused"; campus_id?: string; queue_id?: string }) =>
    request<HdkSlaOverviewRow[]>(`/sla/overview${qs(q)}`),

  // Teams, Availability & Queues
  teams: () => request<HdkTeam[]>("/teams"),
  createTeam: (body: Record<string, unknown>) =>
    request<HdkTeam>("/teams", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  updateTeam: (id: string, body: Record<string, unknown>) =>
    request<HdkTeam>(`/teams/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  setTeamMember: (id: string, body: { user_id: string; role?: "lead" | "member"; remove?: boolean }) =>
    request<Record<string, unknown>>(`/teams/${id}/members`, { method: "PUT", body: JSON.stringify(cleanStrictPayload(body)) }),
  setAvailability: (available: boolean) =>
    request<Record<string, unknown>>("/availability", { method: "PUT", body: JSON.stringify({ available }) }),
  queues: () => request<HdkQueue[]>("/queues"),
  createQueue: (body: Record<string, unknown>) =>
    request<HdkQueue>("/queues", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  updateQueue: (id: string, body: Record<string, unknown>) =>
    request<HdkQueue>(`/queues/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Service Catalogue
  services: (q?: { campus_id?: string; category_id?: string; q?: string }) =>
    request<HdkService[]>(`/services${qs(q)}`),
  createService: (body: Record<string, unknown>) =>
    request<HdkService>("/services", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  service: (id: string) => request<HdkService>(`/services/${id}`),
  updateService: (id: string, body: Record<string, unknown>) =>
    request<HdkService>(`/services/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  retireService: (id: string) =>
    request<HdkService>(`/services/${id}/retire`, { method: "POST", body: JSON.stringify({}) }),

  // Tickets & Lifecycle
  tickets: (q?: {
    status?: HdkTicketStatus;
    queue_id?: string;
    campus_id?: string;
    category_id?: string;
    assigned_to?: string;
    priority?: HdkPriority;
    unassigned?: "true" | "false";
    mine?: "true" | "false";
    archived?: "true" | "false";
    q?: string;
    limit?: number;
    offset?: number;
  }) => request<{ rows: HdkTicket[]; limit: number; offset: number }>(`/tickets${qs(q)}`),
  createTicket: (body: Record<string, unknown>) =>
    request<HdkTicket>("/tickets", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  ticket: (id: string) => request<HdkTicketDetail>(`/tickets/${id}`),
  lookupTicket: (id: string) =>
    request<{ id: string; ticket_no: string; campus_id: string; status: HdkTicketStatus; priority: HdkPriority; closed: boolean }>(
      `/tickets/${id}/lookup`,
    ),
  acknowledgeTicket: (id: string, expected_version: number) =>
    request<HdkTicket>(`/tickets/${id}/acknowledge`, { method: "POST", body: JSON.stringify({ expected_version }) }),
  triageTicket: (id: string, body: Record<string, unknown>) =>
    request<HdkTicket>(`/tickets/${id}/triage`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  assignTicket: (id: string, body: { expected_version: number; user_id?: string; reason?: string }) =>
    request<HdkTicket>(`/tickets/${id}/assign`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  takeTicket: (id: string, expected_version: number) =>
    request<HdkTicket>(`/tickets/${id}/take`, { method: "POST", body: JSON.stringify({ expected_version }) }),
  setTicketStatus: (
    id: string,
    body: { expected_version: number; to: "in_progress" | "awaiting_requester" | "awaiting_third_party"; note?: string },
  ) => request<HdkTicket>(`/tickets/${id}/status`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  resolveTicket: (id: string, body: { expected_version: number; resolution_code: HdkResolutionCode; resolution_summary: string }) =>
    request<HdkTicket>(`/tickets/${id}/resolve`, { method: "POST", body: JSON.stringify(body) }),
  closeTicket: (id: string, expected_version: number) =>
    request<HdkTicket>(`/tickets/${id}/close`, { method: "POST", body: JSON.stringify({ expected_version }) }),
  reopenTicket: (id: string, body: { expected_version: number; reason: string }) =>
    request<HdkTicket>(`/tickets/${id}/reopen`, { method: "POST", body: JSON.stringify(body) }),
  cancelTicket: (id: string, body: { expected_version: number; reason: string }) =>
    request<HdkTicket>(`/tickets/${id}/cancel`, { method: "POST", body: JSON.stringify(body) }),
  duplicateTicket: (id: string, body: { expected_version: number; duplicate_of: string }) =>
    request<HdkTicket>(`/tickets/${id}/duplicate`, { method: "POST", body: JSON.stringify(body) }),
  rateTicket: (id: string, body: { rating: number; comment?: string }) =>
    request<Record<string, unknown>>(`/tickets/${id}/rating`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  escalateTicket: (id: string, body: { expected_version: number; reason: string }) =>
    request<HdkTicket>(`/tickets/${id}/escalate`, { method: "POST", body: JSON.stringify(body) }),
  recalculateSla: (id: string, body: { expected_version: number; reason: string }) =>
    request<HdkTicket>(`/tickets/${id}/sla/recalculate`, { method: "POST", body: JSON.stringify(body) }),

  // Messages & Attachments
  messages: (ticketId: string) => request<HdkTicketDetail["messages"]>(`/tickets/${ticketId}/messages`),
  addMessage: (
    ticketId: string,
    body: { kind: "reply" | "requester_reply" | "internal_note" | "handover" | "clarification"; body: string; mentions?: string[] },
  ) => request<Record<string, unknown>>(`/tickets/${ticketId}/messages`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  attachments: (ticketId: string) => request<HdkAttachment[]>(`/tickets/${ticketId}/attachments`),
  addAttachment: (
    ticketId: string,
    body: {
      document_id: string;
      visibility?: "requester" | "internal";
      classification?: "attachment" | "evidence" | "resolution" | "restricted";
      note?: string;
    },
  ) => request<HdkAttachment>(`/tickets/${ticketId}/attachments`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  attachmentDocument: (ticketId: string, attachmentId: string) =>
    request<{ document_id: string }>(`/tickets/${ticketId}/attachments/${attachmentId}/document`),
  removeAttachment: (ticketId: string, attachmentId: string) =>
    request<Record<string, unknown>>(`/tickets/${ticketId}/attachments/${attachmentId}`, { method: "DELETE" }),

  // Approvals
  requestApproval: (ticketId: string, body: { expected_version: number; reason: string }) =>
    request<HdkApproval>(`/tickets/${ticketId}/approvals`, { method: "POST", body: JSON.stringify(body) }),
  approvals: () => request<HdkApproval[]>("/approvals"),
  decideApproval: (approvalId: string, body: { decision: "approved" | "rejected"; reason: string }) =>
    request<HdkApproval>(`/approvals/${approvalId}/decision`, { method: "POST", body: JSON.stringify(body) }),

  // Cross-module References
  refs: (ticketId: string) => request<HdkRef[]>(`/tickets/${ticketId}/refs`),
  addRef: (
    ticketId: string,
    body: { module: HdkRefModule; ref_type: HdkRefType; ref_id: string; relation?: "related" | "routed_to" | "originated_from" | "caused_by" },
  ) => request<HdkRef>(`/tickets/${ticketId}/refs`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  endRef: (refId: string) => request<Record<string, unknown>>(`/refs/${refId}`, { method: "DELETE" }),
  refsLookup: (q: { ref_type: HdkRefType; ref_id: string }) =>
    request<Array<{ ticket_id: string; ticket_no: string; status: HdkTicketStatus; priority: HdkPriority }>>(`/refs/lookup${qs(q)}`),

  // Escalations
  escalations: (q?: { ticket_id?: string }) => request<HdkEscalationRow[]>(`/escalations${qs(q)}`),

  // Knowledge Base
  articles: (q?: { q?: string; kind?: "faq" | "guide" | "troubleshooting"; category_id?: string; service_id?: string; status?: "draft" | "in_review" | "published" | "archived" }) =>
    request<HdkArticle[]>(`/articles${qs(q)}`),
  createArticle: (body: Record<string, unknown>) =>
    request<HdkArticle>("/articles", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  suggestArticles: (q?: { service_id?: string; category_id?: string; text?: string }) =>
    request<HdkArticle[]>(`/articles/suggest${qs(q)}`),
  article: (id: string) => request<HdkArticle>(`/articles/${id}`),
  updateArticle: (id: string, body: Record<string, unknown>) =>
    request<HdkArticle>(`/articles/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  submitArticle: (id: string, expected_version: number) =>
    request<HdkArticle>(`/articles/${id}/submit`, { method: "POST", body: JSON.stringify({ expected_version }) }),
  reviewArticle: (id: string, body: { decision: "publish" | "return"; note?: string }) =>
    request<HdkArticle>(`/articles/${id}/review`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  archiveArticle: (id: string, reason: string) =>
    request<HdkArticle>(`/articles/${id}/archive`, { method: "POST", body: JSON.stringify({ reason }) }),
  articleFeedback: (id: string, body: { useful: boolean; comment?: string }) =>
    request<Record<string, unknown>>(`/articles/${id}/feedback`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  articleStats: (id: string) =>
    request<{ useful: number; not_useful: number; total: number }>(`/articles/${id}/stats`),
  addArticleDoc: (id: string, document_id: string) =>
    request<Record<string, unknown>>(`/articles/${id}/documents`, { method: "POST", body: JSON.stringify({ document_id }) }),

  // Reports & Audit Trail
  report: (q: { kind: HdkReportKind; from?: string; to?: string; campus_id?: string; export?: "true" | "false" }) =>
    request<HdkReportResponse>(`/reports${qs(q)}`),
  auditTrail: (q?: { action?: string; ref_id?: string; from?: string; to?: string; limit?: number }) =>
    request<HdkAuditEntry[]>(`/audit-trail${qs(q)}`),
};
