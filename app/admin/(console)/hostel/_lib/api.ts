/**
 * DronaIQ Module 31 — Hostel & Boarding Typed Frontend API Client
 * Wired 1-to-1 to all 50 backend route files under /api/v1/hostel/**.
 */

export type HostelCap = "manage" | "decide" | "operate" | "incident" | "view";
export type HostelKind = "boys" | "girls" | "mixed";
export type HostelStatus = "active" | "closed";
export type StaffRole = "warden" | "assistant_warden" | "matron" | "security" | "mess_incharge";
export type ApplicationStatus =
  | "submitted"
  | "approved"
  | "waitlisted"
  | "rejected"
  | "withdrawn"
  | "allocated"
  | "expired";
export type AllocationStatus =
  | "offered"
  | "accepted"
  | "checked_in"
  | "checked_out"
  | "cancelled"
  | "expired"
  | "transferred";
export type BillingState = "not_required" | "pending" | "billed" | "blocked";
export type TransferStatus = "pending" | "approved" | "rejected" | "cancelled" | "completed";
export type LeaveKind = "weekend" | "home" | "medical" | "emergency" | "outing" | "event";
export type LeaveStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "cancelled"
  | "departed"
  | "returned"
  | "overdue"
  | "missing";
export type RollcallSession = "morning" | "evening" | "night";
export type RollcallMarkStatus = "unmarked" | "present" | "absent" | "late" | "medical_room" | "excused" | "on_leave";
export type EditableRollcallMarkStatus = "present" | "absent" | "late" | "medical_room" | "excused";
export type IncidentKind = "discipline" | "safety" | "health" | "property" | "conduct" | "other";
export type IncidentSeverity = "low" | "medium" | "high" | "critical";
export type IncidentStatus = "open" | "under_review" | "resolved" | "escalated" | "closed";
export type VisitorIdProofType =
  | "driving_license"
  | "pan"
  | "voter_id"
  | "passport"
  | "aadhaar_masked"
  | "school_id"
  | "other";
export type VisitorStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "checked_in"
  | "checked_out"
  | "cancelled"
  | "expired";
export type RequestKind = "maintenance" | "complaint" | "other";
export type RequestStatus = "open" | "forwarded" | "resolved" | "closed";
export type NoticeAudience = "guardians" | "staff" | "both";
export type ReportKind = "occupancy" | "allocations" | "leaves" | "attendance" | "incidents" | "visitors";

export interface OccupancySummary {
  beds_total: number;
  occupied: number;
  reserved: number;
  vacant: number;
  upcoming: number;
  waitlisted: number;
}

export interface HostelSettings {
  overdue_grace_minutes?: number;
  missing_after_hours?: number;
}

export interface HostelRecord {
  id: string;
  campus_id: string | null;
  code: string;
  name: string;
  kind: HostelKind;
  status: HostelStatus;
  settings: HostelSettings;
  version: number;
  created_at?: string;
  updated_at?: string;
  occupancy?: OccupancySummary;
  my_access?: HostelCap[] | null;
}

export interface BuildingRecord {
  id: string;
  hostel_id: string;
  code: string;
  name: string;
  floors: number;
  status: "active" | "closed";
}

export interface StaffRecord {
  id: string;
  user_id: string;
  role: StaffRole;
  can_decide: boolean;
  status?: "active" | "ended";
  valid_from?: string | null;
  valid_to?: string | null;
}

export interface HostelDetail extends HostelRecord {
  buildings: BuildingRecord[];
  staff: StaffRecord[];
}

export interface RoomTypeRecord {
  id: string;
  code: string;
  name: string;
  bed_capacity: number;
  facilities: string[];
  fee_structure_id: string | null;
  status: "active" | "retired";
}

export interface StructureBed {
  id: string;
  bed_no: string;
  status: "active" | "out_of_service";
  allocation: {
    id: string;
    status: AllocationStatus;
    student_id: string;
    student_name: string;
    class_label: string | null;
  } | null;
}

export interface StructureRoom {
  id: string;
  building_id: string;
  room_no: string;
  floor_no: number;
  status: "active" | "maintenance" | "closed";
  gender: "male" | "female" | null;
  class_labels: string[];
  facilities: string[];
  room_type: string;
  bed_capacity: number;
  beds: StructureBed[];
}

export interface HostelStructure {
  hostel_id: string;
  occupancy: OccupancySummary;
  rooms: StructureRoom[];
}

export interface ApplicationRecord {
  id: string;
  student_id?: string;
  student_name?: string;
  class_label?: string | null;
  gender?: string | null;
  academic_session_id: string;
  hostel_id: string | null;
  room_type_id?: string | null;
  status: ApplicationStatus;
  priority?: number;
  note?: string | null;
  document_ids?: string[];
  requested_by?: string;
  requested_role?: string;
  decided_by?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
  created_at: string;
  waitlist_position?: number | null;
}

export interface AllocationRecord {
  id: string;
  student_id?: string;
  student_name?: string;
  class_label?: string | null;
  status: AllocationStatus;
  academic_session_id?: string;
  hostel_id?: string;
  hostel?: string;
  room_id?: string;
  room_no?: string;
  bed_id?: string;
  bed_no?: string;
  valid_from: string;
  valid_to: string | null;
  offer_expires_at?: string | null;
  check_in_at?: string | null;
  check_out_at?: string | null;
  end_reason?: string | null;
  billing_state?: BillingState | null;
  invoice_id?: string | null;
  renewal_of?: string | null;
  transferred_from?: string | null;
  created_at?: string;
}

export interface TransferRecord {
  id: string;
  student_id: string;
  student_name?: string;
  allocation_id: string;
  to_bed_id: string;
  reason?: string;
  status: TransferStatus;
  requested_by?: string;
  decided_by?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
  created_at: string;
}

export interface StudentHistoryResponse {
  allocations: AllocationRecord[];
  transfers: Array<{
    id: string;
    status: TransferStatus;
    to_bed_id: string;
    created_at: string;
    decided_at: string | null;
  }>;
}

export interface StudentOverviewResponse {
  student_id: string;
  allocation: {
    id: string;
    status: AllocationStatus;
    hostel: string | null;
    room_no: string | null;
    bed_no: string | null;
    valid_from: string;
    valid_to: string | null;
    offer_expires_at: string | null;
    billing_state: BillingState | null;
  } | null;
  application: {
    id: string;
    status: ApplicationStatus;
    created_at: string;
  } | null;
  open_leaves: Array<{
    id: string;
    kind: LeaveKind;
    status: LeaveStatus;
    from_at: string;
    to_at: string;
    guardian_confirmed: boolean;
  }>;
  recent_attendance: Array<{
    date: string;
    session: RollcallSession;
    status: RollcallMarkStatus;
  }> | null;
  visible_incidents: Array<{
    id: string;
    occurred_at: string;
    summary: string;
    status: IncidentStatus;
  }>;
}

export interface LeaveRecord {
  id: string;
  student_id?: string;
  student_name?: string;
  class_label?: string | null;
  kind: LeaveKind;
  from_at: string;
  to_at: string;
  status: LeaveStatus;
  reason?: string | null;
  guardian_confirmed: boolean;
  requested_by?: string;
  decided_by?: string | null;
  decision_note?: string | null;
  departed_at?: string | null;
  returned_at?: string | null;
  overdue_at?: string | null;
  missing_at?: string | null;
}

export interface RollcallListItem {
  id: string;
  roll_date: string;
  session: RollcallSession;
  status: "open" | "finalized";
  present: number;
  absent: number;
  on_leave: number;
  unmarked: number;
}

export interface RollcallMarkRow {
  student_id: string;
  student_name: string;
  class_label: string | null;
  status: RollcallMarkStatus;
  note: string | null;
  marked_at: string | null;
}

export interface RollcallDetail {
  id: string;
  hostel_id: string;
  roll_date: string;
  session: RollcallSession;
  status: "open" | "finalized";
  taken_by?: string | null;
  finalized_by?: string | null;
  finalized_at?: string | null;
  marks: RollcallMarkRow[];
}

export interface IncidentSummary {
  id: string;
  kind: IncidentKind;
  severity: IncidentSeverity;
  occurred_at: string;
  summary: string;
  status: IncidentStatus;
  guardian_visible: boolean;
  reported_by: string;
  student_count: number;
}

export interface IncidentDetail {
  id: string;
  hostel_id: string;
  kind: IncidentKind;
  severity: IncidentSeverity;
  occurred_at: string;
  summary: string;
  details: string | null;
  status: IncidentStatus;
  resolution: string | null;
  guardian_visible: boolean;
  welfare_ref: string | null;
  discipline_record_id: string | null;
  reported_by: string;
  reviewed_by: string | null;
  closed_at: string | null;
  students: Array<{
    student_id: string;
    role: "involved" | "victim" | "witness";
    student_name: string;
  }>;
}

export interface VisitorRecord {
  id: string;
  student_id?: string;
  student_name?: string;
  visitor_name: string;
  phone_masked?: string;
  relationship: string;
  id_proof_type?: VisitorIdProofType;
  id_proof_last4?: string | null;
  purpose: string;
  expected_at: string;
  status: VisitorStatus;
  guardian_match?: boolean;
  in_at?: string | null;
  out_at?: string | null;
  decision_note?: string | null;
}

export interface HostelRequestRecord {
  id: string;
  hostel_id?: string;
  room_id?: string | null;
  student_id?: string | null;
  kind: RequestKind;
  title: string;
  description?: string | null;
  status: RequestStatus;
  fac_request_id?: string | null;
  desk_ticket_id?: string | null;
  resolution?: string | null;
  created_at: string;
  updated_at?: string;
}

export interface DashboardHostelRow {
  id: string;
  code: string;
  name: string;
  kind: HostelKind;
  status: HostelStatus;
  occupancy: OccupancySummary;
  applications_waiting: number;
  leaves_waiting: number;
  on_leave: number;
  overdue: number;
  missing: number;
  transfers_waiting: number;
  visitors_waiting: number;
  visitors_inside: number;
  open_requests: number;
  open_incidents: number | null;
  billing_blocked: number;
}

export interface DashboardResponse {
  hostels: DashboardHostelRow[];
}

export interface ReportResponse {
  kind: ReportKind;
  from: string;
  to: string;
  rows: Array<Record<string, unknown>>;
}

export interface AuditEventRecord {
  id: string;
  hostel_id: string | null;
  student_id: string | null;
  actor_id: string | null;
  action: string;
  ref_type: string | null;
  ref_id: string | null;
  meta: Record<string, unknown> | null;
  occurred_at: string;
}

export interface MessRosterResponse {
  hostel_id: string;
  on: string;
  boarders: Array<{
    student_id: string;
    student_name: string;
    class_label: string | null;
    room_no: string;
    away: boolean;
  }>;
}

export class HostelApiError extends Error {
  status: number;
  code: string;
  issues?: unknown[];

  constructor(status: number, code: string, message: string, issues?: unknown[]) {
    super(message);
    this.name = "HostelApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }

  get isSelfDecision(): boolean {
    return this.status === 403 && this.message.toLowerCase().includes("self_decision");
  }

  get isVersionConflict(): boolean {
    return this.status === 409 && this.message.toLowerCase().includes("reload");
  }
}

export function describeHostelError(err: unknown): string {
  if (err instanceof HostelApiError) {
    if (err.isSelfDecision) {
      return "Maker-checker restriction: you cannot approve, reject, or close a record you requested or reported. Ask another authorized warden or administrator.";
    }
    if (err.isVersionConflict) {
      return "This hostel was updated by someone else. Reload the latest version before saving changes.";
    }
    if (err.status === 403) {
      return err.message || "You do not have permission for this hostel action.";
    }
    return err.message || `Request failed (${err.status}).`;
  }
  if (err instanceof Error) return err.message;
  return "An unexpected error occurred.";
}

function qs(params?: Record<string, string | number | undefined | null>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v).trim());
    }
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { message: text };
    }
  }
  if (!res.ok) {
    const obj = (parsed && typeof parsed === "object" ? parsed : {}) as Record<string, unknown>;
    const code = typeof obj.error === "string" ? obj.error : `http_${res.status}`;
    const message =
      typeof obj.message === "string"
        ? obj.message
        : typeof obj.error === "string"
          ? obj.error
          : `Request failed with status ${res.status}`;
    const issues = Array.isArray(obj.issues) ? obj.issues : undefined;
    throw new HostelApiError(res.status, code, message, issues);
  }
  return parsed as T;
}

let idemSeq = 0;

export function generateIdempotencyKey(prefix: string): string {
  idemSeq += 1;
  const clean = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "hst";
  return `${clean}-${Date.now().toString(36)}-${idemSeq.toString(36)}`;
}

export function hasHostelCap(hostel: HostelRecord | undefined | null, cap: HostelCap): boolean {
  if (!hostel || !Array.isArray(hostel.my_access)) return false;
  return hostel.my_access.includes(cap);
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

export function isValidIndianMobile(phone: string): boolean {
  return /^\+91[6-9][0-9]{9}$/.test(phone.trim());
}

export function isValidWelfareRef(ref: string): boolean {
  return /^m22:incident:[0-9a-f-]{36}$/.test(ref.trim());
}

export function occupancyPct(occ?: OccupancySummary | null): number {
  if (!occ || occ.beds_total <= 0) return 0;
  return Math.round((occ.occupied / occ.beds_total) * 100);
}

export function csvEscape(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvEscape).join(",")];
  for (const row of rows) {
    lines.push(row.map(csvEscape).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function todayIsoDate(): string {
  // the school day is the Indian calendar day, not the UTC date
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
}

export function statusTone(
  status: string,
): "ok" | "warn" | "danger" | "info" | "gold" | "neutral" {
  switch (status) {
    case "active":
    case "approved":
    case "accepted":
    case "checked_in":
    case "returned":
    case "present":
    case "finalized":
    case "resolved":
    case "completed":
    case "billed":
    case "not_required":
      return "ok";
    case "submitted":
    case "waitlisted":
    case "offered":
    case "requested":
    case "pending":
    case "open":
    case "under_review":
    case "maintenance":
    case "late":
    case "departed":
    case "forwarded":
    case "medium":
      return "warn";
    case "rejected":
    case "overdue":
    case "missing":
    case "absent":
    case "blocked":
    case "out_of_service":
    case "escalated":
    case "high":
    case "critical":
      return "danger";
    case "allocated":
    case "on_leave":
    case "medical_room":
    case "excused":
    case "transferred":
      return "info";
    case "boys":
    case "girls":
    case "mixed":
    case "warden":
      return "gold";
    default:
      return "neutral";
  }
}

export const hostelApi = {
  // Dashboard, reports, audit, M32 mess roster
  dashboard: () => request<DashboardResponse>("/api/v1/hostel/dashboard"),
  report: (kind: ReportKind, q?: { hostel_id?: string; from?: string; to?: string }) =>
    request<ReportResponse>(`/api/v1/hostel/reports/${kind}${qs(q)}`),
  audit: (q?: { hostel_id?: string; action?: string; limit?: number }) =>
    request<AuditEventRecord[]>(`/api/v1/hostel/audit${qs(q)}`),
  messRoster: (hostelId: string, on?: string) =>
    request<MessRosterResponse>(`/api/v1/hostel/hostels/${hostelId}/mess-roster${qs({ on })}`),

  // Structure & staff
  listHostels: (q?: { status?: HostelStatus }) =>
    request<HostelRecord[]>(`/api/v1/hostel/hostels${qs(q)}`),
  createHostel: (body: {
    code: string;
    name: string;
    kind: HostelKind;
    campus_id?: string | null;
    settings?: HostelSettings;
  }) => request<HostelRecord>("/api/v1/hostel/hostels", { method: "POST", body: JSON.stringify(body) }),
  getHostel: (id: string) => request<HostelDetail>(`/api/v1/hostel/hostels/${id}`),
  updateHostel: (
    id: string,
    body: {
      name?: string;
      status?: HostelStatus;
      settings?: HostelSettings;
      expected_version?: number;
    },
  ) => request<HostelRecord>(`/api/v1/hostel/hostels/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  getStructure: (id: string) => request<HostelStructure>(`/api/v1/hostel/hostels/${id}/structure`),
  saveBuilding: (
    hostelId: string,
    body: { code: string; name: string; floors?: number; status?: "active" | "closed" },
  ) =>
    request<BuildingRecord>(`/api/v1/hostel/hostels/${hostelId}/buildings`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listRoomTypes: () => request<RoomTypeRecord[]>("/api/v1/hostel/room-types"),
  saveRoomType: (body: {
    code: string;
    name: string;
    bed_capacity: number;
    facilities?: string[];
    fee_structure_id?: string | null;
    status?: "active" | "retired";
  }) =>
    request<RoomTypeRecord>("/api/v1/hostel/room-types", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  saveRoom: (
    hostelId: string,
    body: {
      id?: string;
      building_id: string;
      room_type_id: string;
      room_no: string;
      floor_no?: number;
      gender?: "male" | "female" | null;
      class_labels?: string[];
      facilities?: string[];
      status?: "active" | "maintenance" | "closed";
      fac_location_id?: string | null;
    },
  ) =>
    request<Record<string, unknown>>(`/api/v1/hostel/hostels/${hostelId}/rooms`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  generateBeds: (roomId: string, count?: number) =>
    request<{ room_id: string; beds: number }>(`/api/v1/hostel/rooms/${roomId}/beds`, {
      method: "POST",
      body: JSON.stringify(count ? { count } : {}),
    }),
  setBedStatus: (bedId: string, status: "active" | "out_of_service") =>
    request<{ id: string; status: string }>(`/api/v1/hostel/beds/${bedId}`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),
  listStaff: (hostelId: string) =>
    request<StaffRecord[]>(`/api/v1/hostel/hostels/${hostelId}/staff`),
  assignStaff: (
    hostelId: string,
    body: { user_id: string; role: StaffRole; can_decide?: boolean; valid_to?: string | null },
  ) =>
    request<StaffRecord>(`/api/v1/hostel/hostels/${hostelId}/staff`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  endStaff: (staffId: string) =>
    request<{ id: string; status: string }>(`/api/v1/hostel/staff/${staffId}`, {
      method: "DELETE",
    }),

  // Applications & waitlist
  listApplications: (q?: {
    student_id?: string;
    hostel_id?: string;
    academic_session_id?: string;
    status?: ApplicationStatus;
    limit?: number;
    offset?: number;
  }) => request<ApplicationRecord[]>(`/api/v1/hostel/applications${qs(q)}`),
  createApplication: (body: {
    student_id: string;
    academic_session_id: string;
    hostel_id?: string | null;
    room_type_id?: string | null;
    note?: string;
    document_ids?: string[];
    idempotency_key: string;
  }) =>
    request<ApplicationRecord>("/api/v1/hostel/applications", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  decideApplication: (
    id: string,
    body: { decision: "approve" | "waitlist" | "reject"; note?: string; priority?: number },
  ) =>
    request<ApplicationRecord>(`/api/v1/hostel/applications/${id}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  withdrawApplication: (id: string) =>
    request<ApplicationRecord>(`/api/v1/hostel/applications/${id}/withdraw`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  offerApplication: (
    id: string,
    body: { bed_id?: string; valid_from?: string; valid_to?: string; expires_hours?: number },
  ) =>
    request<AllocationRecord>(`/api/v1/hostel/applications/${id}/offer`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Allocations, transfers & student views
  listAllocations: (q?: {
    student_id?: string;
    hostel_id?: string;
    academic_session_id?: string;
    status?: AllocationStatus;
    limit?: number;
    offset?: number;
  }) => request<AllocationRecord[]>(`/api/v1/hostel/allocations${qs(q)}`),
  respondOffer: (allocationId: string, accept: boolean) =>
    request<AllocationRecord>(`/api/v1/hostel/allocations/${allocationId}/respond`, {
      method: "POST",
      body: JSON.stringify({ accept }),
    }),
  checkIn: (allocationId: string) =>
    request<AllocationRecord>(`/api/v1/hostel/allocations/${allocationId}/check-in`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  checkOut: (allocationId: string, reason: string) =>
    request<AllocationRecord>(`/api/v1/hostel/allocations/${allocationId}/check-out`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  cancelAllocation: (allocationId: string, reason: string) =>
    request<AllocationRecord>(`/api/v1/hostel/allocations/${allocationId}/cancel`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  renewAllocation: (allocationId: string, body: { session_id: string; expires_hours?: number }) =>
    request<AllocationRecord>(`/api/v1/hostel/allocations/${allocationId}/renew`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  retryBilling: (allocationId: string) =>
    request<{ billing_state: BillingState; invoice_id: string | null }>(
      `/api/v1/hostel/allocations/${allocationId}/bill`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  requestTransfer: (allocationId: string, body: { to_bed_id: string; reason: string }) =>
    request<TransferRecord>(`/api/v1/hostel/allocations/${allocationId}/transfer`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  decideTransfer: (transferId: string, body: { approve: boolean; note?: string }) =>
    request<TransferRecord>(`/api/v1/hostel/transfers/${transferId}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listTransfers: (hostelId: string, status?: TransferStatus) =>
    request<TransferRecord[]>(`/api/v1/hostel/hostels/${hostelId}/transfers${qs({ status })}`),
  studentHistory: (studentId: string) =>
    request<StudentHistoryResponse>(`/api/v1/hostel/students/${studentId}/history`),
  studentOverview: (studentId: string) =>
    request<StudentOverviewResponse>(`/api/v1/hostel/students/${studentId}/overview`),

  // Leave & pass
  listLeaves: (q?: {
    student_id?: string;
    hostel_id?: string;
    status?: LeaveStatus;
    limit?: number;
    offset?: number;
  }) => request<LeaveRecord[]>(`/api/v1/hostel/leaves${qs(q)}`),
  requestLeave: (body: {
    student_id: string;
    kind: LeaveKind;
    from_at: string;
    to_at: string;
    reason: string;
    escort_name?: string;
    idempotency_key: string;
  }) => request<LeaveRecord>("/api/v1/hostel/leaves", { method: "POST", body: JSON.stringify(body) }),
  consentLeave: (leaveId: string) =>
    request<LeaveRecord>(`/api/v1/hostel/leaves/${leaveId}/consent`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  decideLeave: (leaveId: string, body: { approve: boolean; note?: string }) =>
    request<LeaveRecord>(`/api/v1/hostel/leaves/${leaveId}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  departLeave: (leaveId: string) =>
    request<LeaveRecord>(`/api/v1/hostel/leaves/${leaveId}/depart`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  returnLeave: (leaveId: string, note?: string) =>
    request<LeaveRecord>(`/api/v1/hostel/leaves/${leaveId}/return`, {
      method: "POST",
      body: JSON.stringify(note ? { note } : {}),
    }),
  cancelLeave: (leaveId: string) =>
    request<LeaveRecord>(`/api/v1/hostel/leaves/${leaveId}/cancel`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Roll-call
  listRollcalls: (hostelId: string, q?: { from?: string; to?: string }) =>
    request<RollcallListItem[]>(`/api/v1/hostel/hostels/${hostelId}/rollcalls${qs(q)}`),
  openRollcall: (hostelId: string, body: { roll_date: string; session: RollcallSession }) =>
    request<RollcallDetail & { unmarked: number }>(`/api/v1/hostel/hostels/${hostelId}/rollcalls`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getRollcall: (rollcallId: string) =>
    request<RollcallDetail>(`/api/v1/hostel/rollcalls/${rollcallId}`),
  markRollcall: (
    rollcallId: string,
    marks: Array<{ student_id: string; status: EditableRollcallMarkStatus; note?: string | null }>,
  ) =>
    request<{ rollcall_id: string; marked: number; unmarked: number }>(
      `/api/v1/hostel/rollcalls/${rollcallId}/marks`,
      { method: "POST", body: JSON.stringify({ marks }) },
    ),
  finalizeRollcall: (rollcallId: string) =>
    request<RollcallDetail & { absent: number }>(`/api/v1/hostel/rollcalls/${rollcallId}/finalize`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Incidents (restricted)
  listIncidents: (
    hostelId: string,
    q?: { status?: IncidentStatus; severity?: IncidentSeverity; limit?: number; offset?: number },
  ) => request<IncidentSummary[]>(`/api/v1/hostel/hostels/${hostelId}/incidents${qs(q)}`),
  reportIncident: (
    hostelId: string,
    body: {
      kind: IncidentKind;
      severity: IncidentSeverity;
      occurred_at?: string;
      summary: string;
      details?: string;
      guardian_visible?: boolean;
      welfare_ref?: string;
      discipline_record_id?: string;
      students?: Array<{ student_id: string; role?: "involved" | "victim" | "witness" }>;
      idempotency_key: string;
    },
  ) =>
    request<IncidentSummary>(`/api/v1/hostel/hostels/${hostelId}/incidents`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getIncident: (incidentId: string) =>
    request<IncidentDetail>(`/api/v1/hostel/incidents/${incidentId}`),
  updateIncident: (
    incidentId: string,
    body: {
      status?: IncidentStatus;
      resolution?: string;
      guardian_visible?: boolean;
      welfare_ref?: string;
      discipline_record_id?: string;
    },
  ) =>
    request<IncidentSummary>(`/api/v1/hostel/incidents/${incidentId}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  // Visitors
  listVisitors: (q?: {
    hostel_id?: string;
    student_id?: string;
    status?: VisitorStatus;
    limit?: number;
    offset?: number;
  }) => request<VisitorRecord[]>(`/api/v1/hostel/visitors${qs(q)}`),
  requestVisitor: (body: {
    hostel_id: string;
    student_id: string;
    visitor_name: string;
    phone: string;
    relationship: string;
    id_proof_type: VisitorIdProofType;
    id_proof_last4?: string;
    purpose: string;
    expected_at: string;
    idempotency_key: string;
  }) =>
    request<VisitorRecord>("/api/v1/hostel/visitors", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  decideVisitor: (visitorId: string, body: { approve: boolean; note?: string }) =>
    request<VisitorRecord>(`/api/v1/hostel/visitors/${visitorId}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  visitorIn: (visitorId: string, gate_visitor_id?: string) =>
    request<VisitorRecord>(`/api/v1/hostel/visitors/${visitorId}/in`, {
      method: "POST",
      body: JSON.stringify(gate_visitor_id ? { gate_visitor_id } : {}),
    }),
  visitorOut: (visitorId: string) =>
    request<VisitorRecord>(`/api/v1/hostel/visitors/${visitorId}/out`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Requests & notices
  listRequests: (q?: {
    hostel_id?: string;
    student_id?: string;
    status?: RequestStatus;
    kind?: RequestKind;
    limit?: number;
  }) => request<HostelRequestRecord[]>(`/api/v1/hostel/requests${qs(q)}`),
  createRequest: (body: {
    hostel_id: string;
    room_id?: string;
    student_id?: string;
    kind: RequestKind;
    title: string;
    description?: string;
    idempotency_key: string;
  }) =>
    request<HostelRequestRecord>("/api/v1/hostel/requests", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  linkRequest: (
    requestId: string,
    body: { fac_request_id?: string; desk_ticket_id?: string },
  ) =>
    request<HostelRequestRecord>(`/api/v1/hostel/requests/${requestId}/link`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  resolveRequest: (
    requestId: string,
    body: { status: "resolved" | "closed"; resolution: string },
  ) =>
    request<HostelRequestRecord>(`/api/v1/hostel/requests/${requestId}/resolve`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  publishNotice: (
    hostelId: string,
    body: { title: string; body: string; audience?: NoticeAudience },
  ) =>
    request<{ notice_id: string; recipients: number }>(
      `/api/v1/hostel/hostels/${hostelId}/notices`,
      { method: "POST", body: JSON.stringify(body) },
    ),
};
