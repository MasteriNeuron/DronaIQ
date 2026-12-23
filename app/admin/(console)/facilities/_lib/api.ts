export const FACILITY_CATEGORIES = [
  "electrical",
  "plumbing",
  "civil",
  "hvac",
  "it_av",
  "furniture",
  "cleaning",
  "safety",
  "grounds",
  "other",
] as const;

export type FacilityCategory = (typeof FACILITY_CATEGORIES)[number];
export type FacilityPriority = "low" | "normal" | "high" | "urgent";
export type FacilityCondition = "good" | "fair" | "poor" | "unsafe";
export type WorkOrderAccess = "full" | "work" | "contractor" | "own";

export interface FacilitiesApiIssue {
  path: string;
  message: string;
}

export class FacilitiesApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues?: FacilitiesApiIssue[];

  constructor(status: number, code: string, message: string, issues?: FacilitiesApiIssue[]) {
    super(message);
    this.name = "FacilitiesApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export function friendlyFacilitiesError(status: number, code: string, message?: string): string {
  if (status === 403) {
    return message || "You do not have permission for this facilities action in your current role.";
  }
  if (status === 404) {
    return message || "Record not found or outside your assigned campus/contractor scope.";
  }
  if (status === 409) {
    return message || "Conflict detected (stale version, short stock, or separation-of-duties rule). Reload and retry.";
  }
  if (status === 429) {
    return message || "Too many requests right now. Please wait a moment and try again.";
  }
  if (status === 422 || status === 400) {
    return message || "Please check the required fields and value formats.";
  }
  return message || "Unable to complete the facilities request right now.";
}

export function generateIdempotencyKey(prefix: string): string {
  const safe = prefix.replace(/[^a-z0-9_-]/gi, "").slice(0, 22) || "fac";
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
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function rupeesToPaise(input: string | number): number {
  const num = typeof input === "number" ? input : Number(String(input).replace(/,/g, "").trim());
  if (!Number.isFinite(num) || num < 0) return 0;
  return Math.round(num * 100);
}

export function canApproveWorkOrder(access: WorkOrderAccess | undefined, status: string): boolean {
  return access === "full" && status === "pending_approval";
}

export function canAssignWorkOrder(access: WorkOrderAccess | undefined, status: string): boolean {
  return access === "full" && ["approved", "assigned", "in_progress", "on_hold"].includes(status);
}

export function availableTransitionsFor(
  access: WorkOrderAccess | undefined,
  status: string,
): Array<"start" | "hold" | "resume" | "complete" | "close" | "reopen" | "cancel"> {
  if (!access || access === "own") return [];
  const actions: Array<"start" | "hold" | "resume" | "complete" | "close" | "reopen" | "cancel"> = [];
  if (["approved", "assigned"].includes(status)) actions.push("start");
  if (status === "in_progress") actions.push("hold", "complete");
  if (status === "on_hold") actions.push("resume");
  if (access === "full") {
    if (status === "completed") actions.push("close", "reopen");
    if (status === "closed") actions.push("reopen");
    if (!["closed", "cancelled"].includes(status)) actions.push("cancel");
  }
  return actions;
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
    const issues = Array.isArray(parsed.issues) ? (parsed.issues as FacilitiesApiIssue[]) : undefined;
    const rawMsg =
      typeof parsed.message === "string"
        ? parsed.message
        : issues && issues.length > 0
          ? issues.map((i) => `${i.path ? `${i.path}: ` : ""}${i.message}`).join("; ")
          : undefined;
    throw new FacilitiesApiError(res.status, code, friendlyFacilitiesError(res.status, code, rawMsg), issues);
  }

  return parsed as T;
}

/* ---------------- Typed Domain Contracts (Aligned with M23 SQL RPCs) ---------------- */

export interface FacilitiesDashboardResponse {
  scope: "facilities" | "personal";
  campus_id?: string | null;
  // Manager/Principal scope
  requests_waiting?: number;
  work_orders_by_status?: Record<string, number>;
  overdue_work_orders?: number;
  open_emergencies?: number;
  emergencies_to_review?: number;
  inspections_due_week?: number;
  preventive_due_30d?: number;
  compliance_expiring_60d?: number;
  contracts_expiring_60d?: number;
  locations_down?: number;
  unsafe_locations?: number;
  parts_waiting?: number;
  costs_to_approve?: number;
  // Personal scope
  my_open_work_orders?: number;
  my_open_requests?: number;
  my_inspections_due?: number;
}

export interface FacilityLocation {
  id: string;
  campus_id?: string | null;
  parent_id?: string | null;
  kind: "building" | "floor" | "room" | "area" | "outdoor";
  code: string;
  name: string;
  floor_no?: number | null;
  capacity?: number | null;
  use_type?: string | null;
  condition: FacilityCondition;
  safety_critical: boolean;
  status: "active" | "closed";
  version: number;
  children?: FacilityLocation[];
  open_downtime?: Array<{ id: string; impact: string; reason: string; started_at: string }>;
  open_work_orders?: number;
  compliance?: Array<{ id: string; kind: string; title: string; expires_on: string; status: string }>;
  history?: Array<{ kind: string; actor_user_id: string; detail?: Record<string, unknown>; at: string }>;
}

export interface FacilityAsset {
  id: string;
  asset_tag: string;
  name: string;
  category?: string | null;
  brand_model?: string | null;
  campus_id?: string | null;
  location_label?: string | null;
  condition?: string | null;
  status: string;
  warranty_expires_on?: string | null;
  amc_expires_on?: string | null;
  warranty_days_left?: number | null;
  amc_days_left?: number | null;
  open_work_orders: number;
  down: boolean;
}

export interface ServiceContract {
  id: string;
  kind: "amc" | "warranty" | "service";
  title: string;
  vendor_id: string;
  vendor?: string;
  asset_id?: string | null;
  location_id?: string | null;
  campus_id?: string | null;
  starts_on: string;
  ends_on: string;
  days_left?: number;
  cost_paise: number;
  status: "active" | "ended";
  document_ref?: string | null;
}

export interface MaintenanceRequest {
  id: string;
  request_no: string;
  campus_id?: string | null;
  location_id?: string | null;
  asset_id?: string | null;
  category: FacilityCategory;
  priority: FacilityPriority;
  title: string;
  description?: string | null;
  safety_risk: boolean;
  status: string;
  requested_by?: string;
  desk_ticket_id?: string | null;
  incident_ref?: string | null;
  decision_note?: string | null;
  work_order_id?: string | null;
  created_at: string;
  events?: Array<{ kind: string; actor_user_id?: string | null; detail?: Record<string, unknown>; at: string }>;
  documents?: Array<{ id: string; doc_kind: string; label?: string | null; document_ref: string }>;
}

export interface WorkOrder {
  id: string;
  wo_no: string;
  campus_id?: string | null;
  location_id?: string | null;
  asset_id?: string | null;
  request_id?: string | null;
  kind: string;
  category: FacilityCategory;
  priority: FacilityPriority;
  title: string;
  description?: string | null;
  safety_critical?: boolean;
  emergency?: boolean;
  status: string;
  estimated_cost_paise?: number;
  assigned_user_id?: string | null;
  assigned_team_id?: string | null;
  vendor_id?: string | null;
  due_by?: string | null;
  scheduled_for?: string | null;
  completed_at?: string | null;
  emergency_reviewed_at?: string | null;
  version: number;
  created_at: string;
  access?: WorkOrderAccess;
  events?: Array<{ kind: string; actor_user_id?: string | null; detail?: Record<string, unknown>; at: string }>;
  downtime?: Array<{ id: string; impact: string; started_at: string; ended_at?: string | null }>;
  documents?: Array<{ id: string; doc_kind: string; label?: string | null; document_ref: string }>;
  parts?: Array<{
    id: string;
    item_id: string;
    item?: string;
    location_id: string;
    qty_requested: number;
    qty_issued: number;
    qty_returned: number;
    status: string;
    version: number;
  }>;
  costs?: Array<{
    id: string;
    kind: string;
    amount_paise: number;
    status: string;
    over_budget?: boolean;
    vendor_id?: string | null;
    invoice_ref?: string | null;
    journal_entry_id?: string | null;
  }>;
  my_costs?: Array<{
    id: string;
    amount_paise: number;
    status: string;
    invoice_ref?: string | null;
  }>;
  service_records?: Array<{
    vendor_id: string;
    summary?: string | null;
    under_cover?: boolean;
    warranty_claim?: boolean;
    visit_on?: string | null;
  }>;
}

export interface FacilityChecklist {
  id: string;
  campus_id?: string | null;
  name: string;
  kind: "safety" | "preventive" | "inspection";
  items: Array<{ label: string; critical?: boolean }>;
  active: boolean;
  version?: number;
}

export interface FacilitySchedule {
  id: string;
  kind: "preventive" | "inspection";
  title: string;
  location_id?: string | null;
  asset_id?: string | null;
  category?: FacilityCategory;
  priority?: FacilityPriority;
  inspection_kind?: string | null;
  interval_days: number;
  lead_days?: number;
  next_due_on: string;
  checklist_id?: string | null;
  team_id?: string | null;
  estimated_cost_paise?: number;
  active: boolean;
}

export interface FacilityInspection {
  id: string;
  inspection_no?: string;
  location_id?: string | null;
  asset_id?: string | null;
  kind: string;
  due_on: string;
  status: string;
  outcome?: string | null;
  inspector_id?: string | null;
  checklist_id?: string | null;
  checklist_items?: Array<{ label: string; critical?: boolean }>;
  results?: Array<{ result: "pass" | "fail" | "na"; note?: string }>;
  notes?: string | null;
  follow_up_wo_id?: string | null;
}

export interface ComplianceRecord {
  id: string;
  campus_id?: string | null;
  location_id?: string | null;
  kind: string;
  title: string;
  authority?: string | null;
  issued_on?: string | null;
  expires_on: string;
  days_left?: number;
  reminder_days?: number;
  document_ref?: string | null;
  status: "active" | "revoked";
}

export interface AvailabilityItem {
  location_id?: string | null;
  asset_id?: string | null;
  name?: string | null;
  campus_id?: string | null;
  incidents: number;
  down_hours: number;
  availability_pct: number;
}

export interface SparePartRequest {
  id: string;
  wo_id: string;
  wo_no?: string;
  item_id: string;
  item?: string;
  location_id: string;
  qty_requested: number;
  qty_issued: number;
  qty_returned: number;
  status: string;
  note?: string | null;
  created_at?: string;
}

export interface FacilityCost {
  id: string;
  wo_id: string;
  wo_no?: string;
  campus_id?: string | null;
  category?: string;
  kind: "labour" | "vendor" | "parts" | "other";
  amount_paise: number;
  status: string;
  over_budget?: boolean;
  description?: string | null;
  invoice_ref?: string | null;
  document_ref?: string | null;
  cost_date?: string;
  journal_entry_id?: string | null;
}

export interface BudgetReportRow {
  category: string;
  budget_paise: number;
  spent_paise: number;
  approved_paise: number;
  posted_paise: number;
  remaining_paise: number;
}

export interface FacilityVendor {
  id: string;
  name: string;
  status?: string;
  contact_name?: string | null;
  phone?: string | null;
  email?: string | null;
  active_logins?: number;
}

export interface FacilityStaffRow {
  id?: string;
  user_id: string;
  role: "manager" | "technician" | "inspector";
  campus_id?: string | null;
  team_id?: string | null;
  skills?: string[];
  active: boolean;
  full_name?: string | null;
}

export interface FacilityTeam {
  id: string;
  campus_id?: string | null;
  name: string;
  lead_user_id?: string | null;
  active: boolean;
}

export interface FacilitiesReportResponse {
  from: string;
  to: string;
  by_category: Array<{
    category: string;
    opened: number;
    completed: number;
    emergencies: number;
    preventive: number;
    corrective: number;
    avg_hours_to_complete?: number | null;
  }>;
  by_vendor: Array<{
    vendor_id: string;
    name: string;
    work_orders: number;
    spend_paise: number;
  }>;
  inspections: Record<string, number>;
  repeat_breakdowns: Array<{
    asset_id: string;
    asset_tag: string;
    name: string;
    breakdowns: number;
  }>;
  cost_total_paise: number;
}

export interface FacilityAuditEvent {
  seq: number;
  entity_kind: string;
  entity_id: string;
  campus_id?: string | null;
  kind: string;
  actor_user_id: string;
  detail?: Record<string, unknown>;
  at: string;
}

/* ---------------- API Client (All 53 M23 Routes) ---------------- */

export const facilitiesApi = {
  dashboard: (q?: { campus_id?: string }) =>
    request<FacilitiesDashboardResponse>(`/api/v1/facilities/dashboard${buildQuery(q)}`),
  maintenance: (on?: string) =>
    request<Record<string, unknown>>("/api/v1/facilities/maintenance", {
      method: "POST",
      body: JSON.stringify(on ? { on } : {}),
    }),
  reports: (q?: { from?: string; to?: string; campus_id?: string }) =>
    request<FacilitiesReportResponse>(`/api/v1/facilities/reports${buildQuery(q)}`),
  audit: (q?: { entity_kind?: string; entity_id?: string; campus_id?: string; actor_user_id?: string; from?: string; to?: string; limit?: number; offset?: number }) =>
    request<{ items: FacilityAuditEvent[]; limit: number; offset: number }>(`/api/v1/facilities/audit${buildQuery(q)}`),

  settings: {
    get: () => request<{ approval_threshold_paise: number }>("/api/v1/facilities/settings"),
    save: (approval_threshold_paise: number) =>
      request<{ approval_threshold_paise: number }>("/api/v1/facilities/settings", {
        method: "PUT",
        body: JSON.stringify({ approval_threshold_paise }),
      }),
  },
  staff: {
    list: () => request<{ items: FacilityStaffRow[] }>("/api/v1/facilities/staff"),
    save: (body: Record<string, unknown>) =>
      request<FacilityStaffRow>("/api/v1/facilities/staff", { method: "POST", body: JSON.stringify(body) }),
  },
  teams: {
    list: () => request<{ items: FacilityTeam[] }>("/api/v1/facilities/teams"),
    create: (body: Record<string, unknown>) =>
      request<FacilityTeam>("/api/v1/facilities/teams", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Record<string, unknown>) =>
      request<FacilityTeam>(`/api/v1/facilities/teams/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  },
  vendors: {
    list: () => request<{ items: FacilityVendor[] }>("/api/v1/facilities/vendors"),
    saveLogin: (body: { vendor_id: string; user_id: string; action: "grant" | "revoke" }) =>
      request<Record<string, unknown>>("/api/v1/facilities/vendors/logins", { method: "POST", body: JSON.stringify(body) }),
  },

  locations: {
    list: (q?: { campus_id?: string; parent_id?: string; kind?: string; condition?: string; limit?: number; offset?: number }) =>
      request<{ items: FacilityLocation[] }>(`/api/v1/facilities/locations${buildQuery(q)}`),
    get: (id: string) => request<FacilityLocation>(`/api/v1/facilities/locations/${encodeURIComponent(id)}`),
    create: (body: Record<string, unknown>) =>
      request<FacilityLocation>("/api/v1/facilities/locations", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Record<string, unknown>) =>
      request<FacilityLocation>(`/api/v1/facilities/locations/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
    setCondition: (id: string, body: { condition: FacilityCondition; note?: string }) =>
      request<FacilityLocation>(`/api/v1/facilities/locations/${encodeURIComponent(id)}/condition`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },

  assets: {
    list: (q?: { campus_id?: string; condition?: string; warranty_expiring_days?: number; q?: string; limit?: number; offset?: number }) =>
      request<{ items: FacilityAsset[] }>(`/api/v1/facilities/assets${buildQuery(q)}`),
  },

  contracts: {
    list: (q?: { status?: string; expiring_days?: number }) =>
      request<{ items: ServiceContract[] }>(`/api/v1/facilities/contracts${buildQuery(q)}`),
    create: (body: Record<string, unknown>) =>
      request<ServiceContract>("/api/v1/facilities/contracts", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Record<string, unknown>) =>
      request<ServiceContract>(`/api/v1/facilities/contracts/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  },

  requests: {
    list: (q?: { status?: string; priority?: string; campus_id?: string; mine?: string; limit?: number; offset?: number }) =>
      request<{ items: MaintenanceRequest[] }>(`/api/v1/facilities/requests${buildQuery(q)}`),
    get: (id: string) => request<MaintenanceRequest>(`/api/v1/facilities/requests/${encodeURIComponent(id)}`),
    submit: (body: Record<string, unknown>) =>
      request<MaintenanceRequest>("/api/v1/facilities/requests", { method: "POST", body: JSON.stringify(body) }),
    decide: (id: string, body: { decision: "approve" | "reject" | "duplicate"; note?: string }) =>
      request<MaintenanceRequest>(`/api/v1/facilities/requests/${encodeURIComponent(id)}/decision`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    cancel: (id: string, note?: string) =>
      request<MaintenanceRequest>(`/api/v1/facilities/requests/${encodeURIComponent(id)}/cancel`, {
        method: "POST",
        body: JSON.stringify(note ? { note } : {}),
      }),
  },

  workOrders: {
    list: (q?: { status?: string; priority?: string; kind?: string; campus_id?: string; location_id?: string; asset_id?: string; mine?: string; open_only?: string; limit?: number; offset?: number }) =>
      request<{ items: WorkOrder[] }>(`/api/v1/facilities/work-orders${buildQuery(q)}`),
    get: (id: string) => request<WorkOrder>(`/api/v1/facilities/work-orders/${encodeURIComponent(id)}`),
    create: (body: Record<string, unknown>) =>
      request<WorkOrder>("/api/v1/facilities/work-orders", { method: "POST", body: JSON.stringify(body) }),
    approve: (id: string, body: { decision: "approve" | "reject"; note?: string }) =>
      request<WorkOrder>(`/api/v1/facilities/work-orders/${encodeURIComponent(id)}/approval`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    assign: (id: string, body: Record<string, unknown>) =>
      request<WorkOrder>(`/api/v1/facilities/work-orders/${encodeURIComponent(id)}/assignment`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    transition: (id: string, body: Record<string, unknown>) =>
      request<WorkOrder>(`/api/v1/facilities/work-orders/${encodeURIComponent(id)}/transition`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    addNote: (id: string, note: string) =>
      request<{ id: string; ok: boolean }>(`/api/v1/facilities/work-orders/${encodeURIComponent(id)}/notes`, {
        method: "POST",
        body: JSON.stringify({ note }),
      }),
    reviewEmergency: (id: string, note: string) =>
      request<WorkOrder>(`/api/v1/facilities/work-orders/${encodeURIComponent(id)}/emergency-review`, {
        method: "POST",
        body: JSON.stringify({ note }),
      }),
  },

  emergencies: {
    declare: (body: Record<string, unknown>) =>
      request<WorkOrder & { notified?: number; replay?: boolean }>("/api/v1/facilities/emergencies", {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },

  downtime: {
    open: (body: { location_id?: string; asset_id?: string; impact?: "unavailable" | "degraded"; reason: string }) =>
      request<{ id: string }>("/api/v1/facilities/downtime", { method: "POST", body: JSON.stringify(body) }),
    close: (id: string) =>
      request<{ id: string; ended_at: string }>(`/api/v1/facilities/downtime/${encodeURIComponent(id)}/close`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    availability: (q?: { from?: string; to?: string; campus_id?: string }) =>
      request<{ from: string; to: string; items: AvailabilityItem[] }>(`/api/v1/facilities/availability${buildQuery(q)}`),
  },

  checklists: {
    list: () => request<{ items: FacilityChecklist[] }>("/api/v1/facilities/checklists"),
    create: (body: Record<string, unknown>) =>
      request<FacilityChecklist>("/api/v1/facilities/checklists", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Record<string, unknown>) =>
      request<FacilityChecklist>(`/api/v1/facilities/checklists/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  },

  schedules: {
    list: (q?: { active?: string; kind?: string }) =>
      request<{ items: FacilitySchedule[] }>(`/api/v1/facilities/schedules${buildQuery(q)}`),
    create: (body: Record<string, unknown>) =>
      request<FacilitySchedule>("/api/v1/facilities/schedules", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Record<string, unknown>) =>
      request<FacilitySchedule>(`/api/v1/facilities/schedules/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
    run: (on?: string) =>
      request<Record<string, unknown>>("/api/v1/facilities/schedules/run", {
        method: "POST",
        body: JSON.stringify(on ? { on } : {}),
      }),
  },

  inspections: {
    list: (q?: { status?: string; outcome?: string; mine?: string; limit?: number; offset?: number }) =>
      request<{ items: FacilityInspection[] }>(`/api/v1/facilities/inspections${buildQuery(q)}`),
    get: (id: string) => request<FacilityInspection>(`/api/v1/facilities/inspections/${encodeURIComponent(id)}`),
    schedule: (body: Record<string, unknown>) =>
      request<FacilityInspection>("/api/v1/facilities/inspections", { method: "POST", body: JSON.stringify(body) }),
    start: (id: string) =>
      request<FacilityInspection>(`/api/v1/facilities/inspections/${encodeURIComponent(id)}/start`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    complete: (id: string, body: { results: Array<{ result: "pass" | "fail" | "na"; note?: string }>; notes?: string }) =>
      request<FacilityInspection>(`/api/v1/facilities/inspections/${encodeURIComponent(id)}/complete`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },

  compliance: {
    list: (q?: { campus_id?: string; expiring_days?: number; kind?: string }) =>
      request<{ items: ComplianceRecord[] }>(`/api/v1/facilities/compliance${buildQuery(q)}`),
    create: (body: Record<string, unknown>) =>
      request<ComplianceRecord>("/api/v1/facilities/compliance", { method: "POST", body: JSON.stringify(body) }),
    update: (id: string, body: Record<string, unknown>) =>
      request<ComplianceRecord>(`/api/v1/facilities/compliance/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) }),
  },

  parts: {
    list: (q?: { wo_id?: string; status?: string; limit?: number; offset?: number }) =>
      request<{ items: SparePartRequest[] }>(`/api/v1/facilities/parts${buildQuery(q)}`),
    request: (body: Record<string, unknown>) =>
      request<SparePartRequest>("/api/v1/facilities/parts", { method: "POST", body: JSON.stringify(body) }),
    decide: (id: string, body: { decision: "approve" | "reject"; note?: string }) =>
      request<SparePartRequest>(`/api/v1/facilities/parts/${encodeURIComponent(id)}/decision`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    issue: (id: string) =>
      request<SparePartRequest>(`/api/v1/facilities/parts/${encodeURIComponent(id)}/issue`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
    returnPart: (id: string, body: { quantity: number; idempotency_key: string }) =>
      request<SparePartRequest>(`/api/v1/facilities/parts/${encodeURIComponent(id)}/return`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },

  costs: {
    list: (q?: { wo_id?: string; status?: string; category?: string; limit?: number; offset?: number }) =>
      request<{ items: FacilityCost[] }>(`/api/v1/facilities/costs${buildQuery(q)}`),
    add: (body: Record<string, unknown>) =>
      request<FacilityCost>("/api/v1/facilities/costs", { method: "POST", body: JSON.stringify(body) }),
    decide: (id: string, body: { decision: "approve" | "reject"; note?: string }) =>
      request<FacilityCost>(`/api/v1/facilities/costs/${encodeURIComponent(id)}/decision`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
    post: (id: string, body: { expense_account_id: string; payable_account_id: string; entry_date?: string }) =>
      request<FacilityCost>(`/api/v1/facilities/costs/${encodeURIComponent(id)}/posting`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
  },

  budgets: {
    save: (body: { campus_id?: string | null; year_label: string; category: FacilityCategory; amount_paise: number }) =>
      request<Record<string, unknown>>("/api/v1/facilities/budgets", { method: "POST", body: JSON.stringify(body) }),
    report: (q?: { year_label?: string; campus_id?: string }) =>
      request<{ year_label: string; campus_id?: string | null; items: BudgetReportRow[] }>(
        `/api/v1/facilities/budgets/report${buildQuery(q)}`,
      ),
  },

  documents: {
    link: (body: {
      entity_kind: "work_order" | "inspection" | "contract" | "compliance" | "request" | "location";
      entity_id: string;
      document_ref: string;
      doc_kind?: string;
      label?: string;
    }) => request<{ id: string; document_ref: string }>("/api/v1/facilities/documents", { method: "POST", body: JSON.stringify(body) }),
    remove: (id: string) =>
      request<{ id: string }>(`/api/v1/facilities/documents/${encodeURIComponent(id)}`, { method: "DELETE" }),
  },
};
