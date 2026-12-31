export type ItDutyRole =
  | "it_admin"
  | "campus_it_admin"
  | "asset_manager"
  | "technician"
  | "classroom_coordinator"
  | "department_manager"
  | "finance_viewer"
  | "auditor"
  | "external_technician";

export const IT_DUTY_ROLES: ItDutyRole[] = [
  "it_admin",
  "campus_it_admin",
  "asset_manager",
  "technician",
  "classroom_coordinator",
  "department_manager",
  "finance_viewer",
  "auditor",
  "external_technician",
];

export const IT_ASSET_TYPES = [
  "desktop",
  "laptop",
  "tablet",
  "chromebook",
  "interactive_panel",
  "projector",
  "display",
  "printer",
  "scanner",
  "server",
  "network_switch",
  "wifi_ap",
  "av_equipment",
  "lab_computer",
  "other",
] as const;

export const IT_CONDITIONS = ["new", "good", "fair", "poor", "damaged"] as const;
export const IT_OP_STATUSES = ["operational", "degraded", "down", "unavailable"] as const;
export const IT_LIFECYCLES = [
  "received",
  "registered",
  "configured",
  "available",
  "assigned",
  "in_service",
  "under_repair",
  "unavailable",
  "returned",
  "retired",
  "disposed",
] as const;

export interface ItDuty {
  id: string;
  user_id: string;
  role: ItDutyRole;
  campus_id: string | null;
  status: string;
  expires_at: string | null;
  created_at?: string;
}

export interface ItDashboard {
  my_devices: number;
  open_requests_mine: number;
  duties: ItDuty[];
  open_requests: number;
  devices_visible: number;
}

export interface ItAsset {
  id: string;
  campus_id: string;
  asset_tag: string;
  name: string;
  description?: string | null;
  type: string;
  type_label?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serial_no?: string | null;
  purchase_date?: string | null;
  commissioned_on?: string | null;
  warranty_expires_on?: string | null;
  warranty_note?: string | null;
  vendor_id?: string | null;
  purchase_ref?: string | null;
  fixed_asset_id?: string | null;
  location_id?: string | null;
  location_note?: string | null;
  condition: string;
  op_status: string;
  lifecycle: string;
  restricted?: boolean;
  restricted_reason?: string | null;
  retire_requested_at?: string | null;
  retire_requested_by?: string | null;
  retire_reason?: string | null;
  retired_at?: string | null;
  disposed_at?: string | null;
  disposal_method?: string | null;
  wipe_status?: string | null;
  wipe_ref?: string | null;
  version?: number;
  your_access?: "full" | "basic" | "own";
  created_at?: string;
  updated_at?: string;
}

export interface ItAssetHistory {
  lifecycle: Array<{
    id?: string;
    from_state: string | null;
    to_state: string;
    reason?: string | null;
    changed_by?: string;
    created_at: string;
  }>;
  assignments: ItAssignment[];
  relocations: Array<{
    id?: string;
    from_location_id?: string | null;
    to_location_id?: string | null;
    from_campus_id?: string | null;
    to_campus_id?: string | null;
    reason?: string | null;
    created_at: string;
  }>;
  inspections: Array<{
    id?: string;
    condition: string;
    end_of_life?: boolean;
    replace_recommended?: boolean;
    note?: string | null;
    created_at: string;
  }>;
}

export interface ItAssignment {
  id: string;
  asset_id: string;
  asset_tag?: string;
  asset_name?: string;
  kind: "staff" | "room" | "lab" | "student";
  staff_id?: string | null;
  location_id?: string | null;
  student_id?: string | null;
  status: "active" | "returned" | "transferred";
  issue_condition?: string | null;
  return_condition?: string | null;
  accessories?: string[] | null;
  reason?: string | null;
  acknowledged_at?: string | null;
  acknowledged_how?: string | null;
  created_at: string;
  returned_at?: string | null;
}

export interface ItRoomSummary {
  location_id: string;
  campus_id?: string;
  location_name?: string;
  location_code?: string;
  kind: "classroom" | "smart_classroom" | "lab" | "other";
  config_note?: string | null;
  network_asset_id?: string | null;
  ready?: boolean | null;
  device_count?: number;
}

export interface ItRoomDetail {
  location: { id: string; campus_id: string; code?: string; name?: string; kind?: string };
  profile: ItRoomSummary | null;
  devices: ItAsset[];
  readiness: {
    display_ok: boolean;
    audio_ok: boolean;
    network_ok: boolean;
    power_ok: boolean;
    ready: boolean;
    note?: string | null;
    created_at: string;
  } | null;
}

export interface ItTicket {
  id: string;
  ticket_no: string;
  asset_id: string | null;
  campus_id: string;
  kind: "fault" | "support_request" | "repair";
  priority: "low" | "normal" | "high" | "urgent";
  status: "open" | "assigned" | "diagnosing" | "awaiting_vendor" | "repaired" | "verified" | "closed" | "cancelled";
  title: string;
  description?: string | null;
  diagnosis?: string | null;
  resolution?: string | null;
  reporter_user_id?: string;
  technician_user_id?: string | null;
  vendor_id?: string | null;
  vendor_ref?: string | null;
  replace_recommended?: boolean;
  facilities_request_id?: string | null;
  downtime_from?: string | null;
  downtime_to?: string | null;
  version?: number;
  created_at: string;
  events?: Array<{
    id?: string;
    kind?: string;
    body?: string | null;
    note?: string | null;
    actor_user_id?: string;
    created_at: string;
  }>;
}

export interface ItContract {
  id: string;
  campus_id: string;
  kind: "extended_warranty" | "amc" | "support";
  asset_id: string | null;
  vendor_id: string | null;
  provider_name: string | null;
  reference: string | null;
  coverage: string | null;
  contact_ref: string | null;
  starts_on: string;
  ends_on: string;
  remind_days: number;
  status: "active" | "expired" | "cancelled";
}

export interface ItExpiringSummary {
  warranties: Array<{ asset_id: string; asset_tag: string; campus_id: string; expires_on: string }>;
  contracts: Array<{ id: string; kind: string; campus_id: string; ends_on: string }>;
  licences: Array<{ id: string; software_id: string; valid_to: string }>;
}

export interface ItVendorPerformance {
  vendor_id: string;
  reviews: number;
  average_rating: number | string | null;
  repairs: number;
  median_repair_hours: number | string | null;
}

export interface ItSoftware {
  id: string;
  name: string;
  publisher?: string | null;
  version?: string | null;
  category: string;
  status: string;
}

export interface ItLicence {
  id: string;
  software_id: string;
  campus_id: string | null;
  licence_type: "per_device" | "per_user" | "site" | "subscription" | "open_source";
  seats: number | null;
  seats_in_use: number;
  valid_from: string | null;
  valid_to: string | null;
  vendor_id: string | null;
  purchase_ref: string | null;
  status: string;
  has_secret_ref: boolean;
  compliance: "compliant" | "expiring" | "over_licensed" | "expired" | "cancelled";
}

export interface ItPostureEntry {
  source: "manual" | "provider";
  encryption: string;
  os_name: string | null;
  os_version: string | null;
  patch_status: string;
  endpoint_protection: string;
  compliance: string;
  risk_class: string;
  last_checkin: string | null;
  updated_at: string;
  verification: "manual_unverified" | "provider_reported";
}

export interface ItPostureResponse {
  asset_id: string;
  manual: ItPostureEntry | null;
  provider: ItPostureEntry | null;
  verified_secure: boolean;
  note: string;
}

export interface ItIncident {
  id: string;
  asset_id: string;
  kind: "lost" | "stolen" | "compromised" | "other";
  status: "reported" | "confirmed" | "recovered" | "closed";
  security_ref?: string | null;
  note?: string | null;
  reported_by?: string;
  created_at: string;
}

export interface ItAuditCampaign {
  id: string;
  campus_id: string;
  name: string;
  scope_type: string | null;
  due_on: string | null;
  status: "draft" | "open" | "submitted" | "approved" | "closed";
  item_count?: number;
  created_by?: string;
  created_at: string;
  summary?: Record<string, number> | null;
  items?: ItAuditItem[];
}

export interface ItAuditItem {
  id: string;
  asset_id: string;
  asset_tag: string;
  result: string;
  assigned_to: string | null;
  expected_location_id: string | null;
  found_location_id: string | null;
  resolution: string | null;
  resolved: boolean;
}

export interface ItDocumentLink {
  id: string;
  document_id: string;
  kind: string;
  linked_at: string;
}

export interface ItReportData {
  total: number;
  by_type: Record<string, number>;
  by_campus: Record<string, number>;
  by_location: Record<string, number>;
  by_lifecycle: Record<string, number>;
  assigned: number;
  available: number;
  warranty_expiring_60d: number;
  warranty_expired: number;
  contracts_expiring_60d: number;
  repairs: {
    total: number;
    open: number;
    median_turnaround_hours: number | null;
    downtime_hours: number;
  };
  damaged: number;
  restricted: number;
  licences: Array<{ software_id: string; seats: number | null; in_use: number; valid_to: string | null }>;
  classroom_readiness: { rooms: number; ready: number };
  audits: Record<string, number>;
  procurement_links: { with_finance_record: number; with_purchase_ref_only: number; unlinked: number };
  compliance: {
    provider_compliant: number;
    provider_non_compliant: number;
    no_provider_data: number;
  } | null;
}

export interface ItAuditTrailEntry {
  at: string;
  action: string;
  actor_user_id: string | null;
  campus_id: string | null;
  asset_id: string | null;
  ref_type: string | null;
  ref_id: string | null;
}

export interface ItCapabilities {
  roles: ItDutyRole[];
  hasAnyDuty: boolean;
  isItAdmin: boolean;
  isCampusItAdmin: boolean;
  canWriteAssets: boolean;
  canCorrectAsset: boolean;
  canRetireApproveOrDispose: boolean;
  canAssignToPeople: boolean;
  canAssignToRooms: boolean;
  canManageRooms: boolean;
  canCheckReadiness: boolean;
  canManageTickets: boolean;
  canWorkTickets: boolean;
  canVerifyRepairs: boolean;
  canManageContracts: boolean;
  canViewContracts: boolean;
  canManageSoftware: boolean;
  canViewSoftware: boolean;
  canViewSecurity: boolean;
  canEditPosture: boolean;
  canLiftRestrictionOrRevoke: boolean;
  canManageAudits: boolean;
  canApproveAudits: boolean;
  canViewReports: boolean;
  canViewAuditTrail: boolean;
}

/**
 * Derive UI capabilities strictly from the server-returned M36 duties (`GET /api/v1/it-assets/duties/me`).
 * Never infer IT access from a generic school role (principal, administrator, or teacher).
 */
export function deriveItCapabilities(duties: ItDuty[] | null | undefined): ItCapabilities {
  const active = (duties ?? []).filter((d) => d.status === "active" || !d.status);
  const roles = Array.from(new Set(active.map((d) => d.role)));
  const has = (...allowed: ItDutyRole[]) => allowed.some((r) => roles.includes(r));

  return {
    roles,
    hasAnyDuty: roles.length > 0,
    isItAdmin: has("it_admin"),
    isCampusItAdmin: has("campus_it_admin"),
    canWriteAssets: has("it_admin", "campus_it_admin", "asset_manager"),
    canCorrectAsset: has("it_admin", "campus_it_admin"),
    canRetireApproveOrDispose: has("it_admin", "campus_it_admin"),
    canAssignToPeople: has("it_admin", "campus_it_admin", "asset_manager"),
    canAssignToRooms: has("it_admin", "campus_it_admin", "asset_manager", "classroom_coordinator"),
    canManageRooms: has("it_admin", "campus_it_admin", "asset_manager", "classroom_coordinator"),
    canCheckReadiness: has("it_admin", "campus_it_admin", "asset_manager", "classroom_coordinator", "technician"),
    canManageTickets: has("it_admin", "campus_it_admin", "asset_manager"),
    canWorkTickets: has("it_admin", "campus_it_admin", "asset_manager", "technician", "external_technician"),
    canVerifyRepairs: has("it_admin", "campus_it_admin", "asset_manager"),
    canManageContracts: has("it_admin", "campus_it_admin", "asset_manager"),
    canViewContracts: has("it_admin", "campus_it_admin", "asset_manager", "finance_viewer", "auditor"),
    canManageSoftware: has("it_admin", "campus_it_admin", "asset_manager"),
    canViewSoftware: has("it_admin", "campus_it_admin", "asset_manager", "technician", "finance_viewer", "auditor"),
    canViewSecurity: has("it_admin", "campus_it_admin", "technician", "auditor"),
    canEditPosture: has("it_admin", "campus_it_admin", "technician"),
    canLiftRestrictionOrRevoke: has("it_admin", "campus_it_admin"),
    canManageAudits: has("it_admin", "campus_it_admin", "asset_manager"),
    canApproveAudits: has("it_admin", "campus_it_admin"),
    canViewReports: has("it_admin", "campus_it_admin", "asset_manager", "finance_viewer", "auditor"),
    canViewAuditTrail: has("it_admin", "auditor"),
  };
}

export class ItApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Remove undefined / empty-string keys so strict M36 Zod schemas never reject with 422. */
export function cleanStrictPayload<T extends Record<string, unknown>>(raw: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === "") continue;
    out[k] = v;
  }
  return out;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1/it-assets${path}`, {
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
    const msg =
      res.status === 403
        ? "Not permitted for your current IT duty or separation-of-duties rule."
        : res.status === 404
          ? "Record not found or outside your permitted scope."
          : rawMsg ?? `Request failed (${res.status})`;
    throw new ItApiError(msg, res.status, typeof obj.code === "string" ? obj.code : undefined);
  }
  return data as T;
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

export function makeItIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 14)
      : `${Date.now().toString(36)}-${Math.floor(performance.now() * 1000).toString(36)}`;
  return `${prefix}-${rand}`;
}

export function formatLabel(raw: string | null | undefined): string {
  if (!raw) return "—";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\bIt\b/g, "IT").replace(/\bAmc\b/g, "AMC").replace(/\bRma\b/g, "RMA");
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

export const itApi = {
  // Duties, settings & dashboard
  myDuties: () => request<ItDuty[]>("/duties/me"),
  duties: () => request<ItDuty[]>("/duties"),
  assignDuty: (body: Record<string, unknown>) =>
    request<ItDuty>("/duties", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  endDuty: (id: string) => request<ItDuty>(`/duties/${id}`, { method: "DELETE" }),
  settings: () => request<{ allow_student_assignment: boolean }>("/settings"),
  saveSettings: (allow_student_assignment: boolean) =>
    request<{ allow_student_assignment: boolean }>("/settings", {
      method: "PUT",
      body: JSON.stringify({ allow_student_assignment }),
    }),
  dashboard: () => request<ItDashboard>("/dashboard"),

  // Registry & lifecycle
  assets: (filters?: { campus_id?: string; type?: string; lifecycle?: string; location_id?: string; q?: string; limit?: number; offset?: number }) =>
    request<ItAsset[]>(`/assets${qs(filters)}`),
  createAsset: (body: Record<string, unknown>) =>
    request<ItAsset>("/assets", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  assetFromFixed: (fixedId: string, body: Record<string, unknown>) =>
    request<ItAsset>(`/assets/from-fixed-asset/${fixedId}`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  duplicates: (q: { serial_no?: string; asset_tag?: string }) => request<ItAsset[]>(`/assets/duplicates${qs(q)}`),
  asset: (id: string) => request<ItAsset>(`/assets/${id}`),
  updateAsset: (id: string, body: Record<string, unknown>) =>
    request<ItAsset>(`/assets/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  correctAsset: (id: string, body: { field: "asset_tag" | "serial_no" | "manufacturer"; value: string; reason: string }) =>
    request<ItAsset>(`/assets/${id}/corrections`, { method: "POST", body: JSON.stringify(body) }),
  transition: (id: string, body: { to: string; reason?: string; expected_version?: number }) =>
    request<ItAsset>(`/assets/${id}/transition`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  history: (id: string) => request<ItAssetHistory>(`/assets/${id}/history`),
  addInspection: (id: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/assets/${id}/inspections`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  requestRetire: (id: string, reason: string) =>
    request<ItAsset>(`/assets/${id}/retire-request`, { method: "POST", body: JSON.stringify({ reason }) }),
  decideRetire: (id: string, body: { approve: boolean; note?: string }) =>
    request<ItAsset>(`/assets/${id}/retire-decision`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  dispose: (id: string, body: { wipe_status: "not_applicable" | "confirmed" | "not_confirmed"; wipe_ref?: string; method: string }) =>
    request<ItAsset>(`/assets/${id}/dispose`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  relocate: (id: string, body: { location_id: string; reason: string }) =>
    request<ItAsset>(`/assets/${id}/relocate`, { method: "POST", body: JSON.stringify(body) }),

  // Assignments & transfers
  assignments: (filters?: { status?: string; asset_id?: string; limit?: number; offset?: number }) =>
    request<ItAssignment[]>(`/assignments${qs(filters)}`),
  myDevices: () => request<ItAssignment[]>("/assignments/mine"),
  assign: (assetId: string, body: Record<string, unknown>) =>
    request<ItAssignment>(`/assets/${assetId}/assign`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  transfer: (assetId: string, body: Record<string, unknown>) =>
    request<ItAssignment>(`/assets/${assetId}/transfer`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  returnDevice: (assignmentId: string, body: { return_condition: string; note?: string }) =>
    request<ItAssignment>(`/assignments/${assignmentId}/return`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  acknowledge: (assignmentId: string, on_behalf?: boolean) =>
    request<{ how: string; replayed?: boolean }>(`/assignments/${assignmentId}/acknowledge`, {
      method: "POST",
      body: JSON.stringify(on_behalf ? { on_behalf: true } : {}),
    }),

  // Classrooms & labs
  rooms: (filters?: { campus_id?: string; kind?: string }) => request<ItRoomSummary[]>(`/rooms${qs(filters)}`),
  saveRoom: (body: Record<string, unknown>) =>
    request<ItRoomSummary>("/rooms", { method: "PUT", body: JSON.stringify(cleanStrictPayload(body)) }),
  room: (locationId: string) => request<ItRoomDetail>(`/rooms/${locationId}`),
  addReadiness: (locationId: string, body: { display_ok: boolean; audio_ok: boolean; network_ok: boolean; power_ok: boolean; note?: string }) =>
    request<{ ready: boolean }>(`/rooms/${locationId}/readiness`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Service desk & repairs
  tickets: (filters?: { status?: string; asset_id?: string; mine?: "true" | "false"; limit?: number; offset?: number }) =>
    request<ItTicket[]>(`/tickets${qs(filters)}`),
  createTicket: (body: Record<string, unknown>) =>
    request<ItTicket>("/tickets", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  ticket: (id: string) => request<ItTicket>(`/tickets/${id}`),
  assignTicket: (id: string, technician_user_id: string) =>
    request<ItTicket>(`/tickets/${id}/assign`, { method: "POST", body: JSON.stringify({ technician_user_id }) }),
  progressTicket: (id: string, body: Record<string, unknown>) =>
    request<ItTicket>(`/tickets/${id}/progress`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  verifyTicket: (id: string, body: { vendor_rating?: number; vendor_note?: string }) =>
    request<ItTicket>(`/tickets/${id}/verify`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  closeTicket: (id: string, body: { cancel?: boolean; note?: string }) =>
    request<ItTicket>(`/tickets/${id}/close`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  noteTicket: (id: string, body: string) =>
    request<{ ok: boolean }>(`/tickets/${id}/notes`, { method: "POST", body: JSON.stringify({ body }) }),

  // Warranty, AMC & vendor performance
  contracts: (filters?: { status?: string; asset_id?: string }) => request<ItContract[]>(`/contracts${qs(filters)}`),
  saveContract: (body: Record<string, unknown>) =>
    request<ItContract>("/contracts", { method: "PUT", body: JSON.stringify(cleanStrictPayload(body)) }),
  expiring: (days = 60) => request<ItExpiringSummary>(`/expiring${qs({ days })}`),
  vendorPerformance: (vendorId: string) => request<ItVendorPerformance>(`/vendors/${vendorId}/performance`),
  reviewVendor: (vendorId: string, body: { rating: number; note?: string; ticket_id?: string }) =>
    request<Record<string, unknown>>(`/vendors/${vendorId}/reviews`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Software & licences
  software: () => request<ItSoftware[]>("/software"),
  saveSoftware: (body: Record<string, unknown>) =>
    request<ItSoftware>("/software", { method: "PUT", body: JSON.stringify(cleanStrictPayload(body)) }),
  licences: (software_id?: string) => request<ItLicence[]>(`/licences${qs({ software_id })}`),
  saveLicence: (body: Record<string, unknown>) =>
    request<ItLicence>("/licences", { method: "PUT", body: JSON.stringify(cleanStrictPayload(body)) }),
  recordInstall: (licenceId: string, body: { asset_id?: string; user_id?: string }) =>
    request<{ id: string }>(`/licences/${licenceId}/installs`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  removeInstall: (installId: string) => request<{ id: string }>(`/installs/${installId}`, { method: "DELETE" }),

  // Security posture, incidents & revocations
  posture: (assetId: string) => request<ItPostureResponse>(`/assets/${assetId}/posture`),
  setPosture: (assetId: string, body: Record<string, unknown>) =>
    request<ItPostureEntry>(`/assets/${assetId}/posture`, { method: "PUT", body: JSON.stringify(cleanStrictPayload(body)) }),
  incidents: (status?: string) => request<ItIncident[]>(`/incidents${qs({ status })}`),
  reportIncident: (assetId: string, body: { kind: string; security_ref?: string; note?: string }) =>
    request<ItIncident>(`/assets/${assetId}/incidents`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  resolveIncident: (incidentId: string, body: { status: string; note?: string; lift_restriction?: boolean }) =>
    request<ItIncident>(`/incidents/${incidentId}/resolve`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  requestRevocation: (assetId: string, reason: string) =>
    request<{ id: string; status: string }>(`/assets/${assetId}/revocations`, { method: "POST", body: JSON.stringify({ reason }) }),
  decideRevocation: (revocationId: string, body: { actioned: boolean; note: string }) =>
    request<{ id: string; status: string }>(`/revocations/${revocationId}/decision`, { method: "POST", body: JSON.stringify(body) }),

  // Audits
  audits: (status?: string) => request<ItAuditCampaign[]>(`/audits${qs({ status })}`),
  createAudit: (body: Record<string, unknown>) =>
    request<ItAuditCampaign>("/audits", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  audit: (id: string) => request<ItAuditCampaign>(`/audits/${id}`),
  openAudit: (id: string) => request<ItAuditCampaign>(`/audits/${id}/open`, { method: "POST", body: JSON.stringify({}) }),
  assignAudit: (id: string, body: { user_id: string; location_id?: string }) =>
    request<Record<string, unknown>>(`/audits/${id}/assign`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  verifyAuditItem: (itemId: string, body: Record<string, unknown>) =>
    request<ItAuditItem>(`/audit-items/${itemId}/verify`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  resolveAuditItem: (itemId: string, resolution: string) =>
    request<ItAuditItem>(`/audit-items/${itemId}/resolve`, { method: "POST", body: JSON.stringify({ resolution }) }),
  submitAudit: (id: string) => request<ItAuditCampaign>(`/audits/${id}/submit`, { method: "POST", body: JSON.stringify({}) }),
  approveAudit: (id: string) => request<ItAuditCampaign>(`/audits/${id}/approve`, { method: "POST", body: JSON.stringify({}) }),
  closeAudit: (id: string) => request<ItAuditCampaign>(`/audits/${id}/close`, { method: "POST", body: JSON.stringify({}) }),

  // Documents, reports & audit trail
  documents: (ref_type: "asset" | "contract" | "licence" | "ticket", ref_id: string) =>
    request<ItDocumentLink[]>(`/documents${qs({ ref_type, ref_id })}`),
  linkDocument: (body: { ref_type: "asset" | "contract" | "licence" | "ticket"; ref_id: string; document_id: string; kind: string }) =>
    request<{ linked: boolean }>("/documents", { method: "POST", body: JSON.stringify(body) }),
  report: (campus_id?: string) => request<ItReportData>(`/reports${qs({ campus_id })}`),
  auditTrail: (filters?: { asset_id?: string; limit?: number }) => request<ItAuditTrailEntry[]>(`/audit-trail${qs(filters)}`),
};
