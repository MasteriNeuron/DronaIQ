export interface MedicalApiIssue {
  path: string;
  message: string;
}

export class MedicalApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly issues?: MedicalApiIssue[];

  constructor(status: number, code: string, message: string, issues?: MedicalApiIssue[]) {
    super(message);
    this.name = "MedicalApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

export function friendlyMedicalError(status: number, code: string, message?: string): string {
  if (status === 403) {
    return message || "You do not have permission to view or modify this restricted record.";
  }
  if (status === 404) {
    return message || "Record not found or outside your assigned campus/role scope.";
  }
  if (status === 409) {
    return message || "This record changed or cannot complete in its current state. Reload and try again.";
  }
  if (status === 429) {
    return message || "Emergency access limit reached (5 per hour). Please contact the principal.";
  }
  if (status === 422 || status === 400) {
    return message || "Please check the required fields and try again.";
  }
  return message || "Unable to complete the request right now. Please try again.";
}

export function generateIdempotencyKey(prefix: string): string {
  const safePrefix = prefix.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || "med";
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return `${safePrefix}-${rand}`.slice(0, 96);
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.trim());
}

export function remainingMinutesUntil(isoDate: string | null | undefined, nowMs = Date.now()): number {
  if (!isoDate) return 0;
  const target = Date.parse(isoDate);
  if (Number.isNaN(target)) return 0;
  return Math.max(0, Math.ceil((target - nowMs) / 60_000));
}

export function isWindowActive(isoDate: string | null | undefined, nowMs = Date.now()): boolean {
  if (!isoDate) return false;
  const target = Date.parse(isoDate);
  return !Number.isNaN(target) && target > nowMs;
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function buildCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, headers: readonly string[], rows: readonly (readonly unknown[])[]): void {
  const csv = buildCsv(headers, rows);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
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
    const issues = Array.isArray(parsed.issues)
      ? (parsed.issues as MedicalApiIssue[])
      : undefined;
    const rawMsg =
      typeof parsed.message === "string"
        ? parsed.message
        : issues && issues.length > 0
          ? issues.map((i) => `${i.path ? `${i.path}: ` : ""}${i.message}`).join("; ")
          : undefined;
    throw new MedicalApiError(res.status, code, friendlyMedicalError(res.status, code, rawMsg), issues);
  }

  return parsed as T;
}

/* ---------------- Typed Domain Contracts (Aligned with M22 SQL RPCs) ---------------- */

export interface MedicalDashboardData {
  medical?: {
    visits_today: number;
    open_visits: number;
    open_incidents: number;
    serious_incidents_30d: number;
    students_with_alerts: number;
    immunizations_overdue: number;
    screening_followups_due: number;
    batches_expiring_30d: number;
    emergency_accesses_7d: number;
  };
  welfare?: {
    open_cases: number;
    referrals_waiting: number;
    followups_due: number;
  };
}

export interface HealthAlertStudent {
  student_id: string;
  student_name: string;
  campus_id?: string | null;
  alerts: Array<{
    kind: string;
    name: string;
    severity: string;
    action_plan?: string | null;
  }>;
}

export interface MedicalCondition {
  id: string;
  kind: "allergy" | "chronic" | "disability" | "dietary" | "other";
  name: string;
  severity: "mild" | "moderate" | "severe" | "life_threatening";
  reaction?: string | null;
  action_plan?: string | null;
  is_alert?: boolean;
  status?: "active" | "resolved";
  onset_on?: string | null;
  version?: number;
}

export interface MedicalContact {
  id: string;
  guardian_id?: string | null;
  name: string;
  phone: string;
  relationship?: string | null;
  priority: number;
  can_authorize_treatment?: boolean;
  active?: boolean;
}

export interface MedicalConsent {
  id: string;
  kind: "medication_administration" | "emergency_treatment" | "data_sharing" | "screening" | "counselling";
  scope?: string | null;
  guardian_id?: string | null;
  status: string;
  valid_from?: string | null;
  valid_to?: string | null;
  evidence_ref?: string | null;
}

export interface MedicationOrder {
  id: string;
  name: string;
  dose: string;
  route: string;
  frequency: string;
  starts_on?: string | null;
  ends_on?: string | null;
  prescriber?: string | null;
  instructions?: string | null;
  status?: string;
  version?: number;
  requires_consent?: boolean;
  supply_id?: string | null;
}

export interface MedicationHistoryEntry {
  id: string;
  medication_id: string;
  medication_name?: string;
  administered_at: string;
  outcome: "given" | "refused" | "missed" | "held";
  dose_given?: string | null;
  note?: string | null;
  administered_by?: string;
  emergency_override?: boolean;
}

export interface StudentMedicalProfileResponse {
  student_id: string;
  campus_id?: string | null;
  student_name: string;
  profile: {
    blood_group?: string | null;
    height_cm?: number | null;
    weight_kg?: number | null;
    physician_name?: string | null;
    physician_phone?: string | null;
    history_summary?: string | null;
    emergency_treatment_note?: string | null;
    version: number;
    updated_at?: string | null;
  } | null;
  conditions: MedicalCondition[];
  contacts: MedicalContact[];
  medications: MedicationOrder[];
  consents: MedicalConsent[];
}

export interface EmergencyAlertCard {
  student_id: string;
  student_name: string;
  blood_group?: string | null;
  emergency_treatment_note?: string | null;
  alerts?: Array<{
    kind: string;
    name: string;
    severity: string;
    reaction?: string | null;
    action_plan?: string | null;
  }>;
  conditions?: MedicalCondition[];
  medications?: MedicationOrder[];
  contacts?: MedicalContact[];
  consents?: Array<{ kind: string }>;
}

export interface EmergencyAccessResponse {
  access_id: string;
  expires_at: string;
  replay: boolean;
  guardians_notified: number;
  card: EmergencyAlertCard;
}

export interface EmergencyAccessLogEntry {
  id: string;
  student_id: string;
  student_name: string;
  actor_user_id: string;
  actor_role: string;
  reason: string;
  created_at: string;
  expires_at: string;
  campus_id?: string | null;
}

export interface ClinicVisit {
  id: string;
  visit_no: string;
  student_id: string;
  student_name?: string;
  visited_at: string;
  complaint: string;
  vitals?: Record<string, string | number> | null;
  assessment?: string | null;
  treatment?: string | null;
  outcome?: string | null;
  follow_up_on?: string | null;
  status: string;
  version: number;
  closed_at?: string | null;
}

export interface MedicalIncident {
  id: string;
  incident_no: string;
  student_id: string;
  student_name?: string;
  campus_id?: string | null;
  kind: string;
  severity: "minor" | "moderate" | "serious" | "critical";
  status: string;
  occurred_at: string;
  location?: string | null;
  description?: string | null;
  first_aid?: string | null;
  witnesses?: string | null;
  hospital_referral?: boolean;
  version?: number;
  events?: Array<{
    id: string;
    kind: string;
    actor_user_id: string;
    note?: string | null;
    at: string;
  }>;
  notices?: Array<{
    guardian_id: string;
    status: string;
    urgency: string;
    delivered_at?: string | null;
    acknowledged_at?: string | null;
  }>;
}

export interface MedicalDocumentItem {
  id: string;
  doc_kind: string;
  label?: string | null;
  document_ref: string;
  valid_from?: string | null;
  valid_to?: string | null;
  created_at: string;
}

export interface ImmunizationItem {
  id: string;
  student_id?: string;
  student_name?: string;
  vaccine: string;
  dose_no: number;
  status: "given" | "due" | "overdue" | "exempt";
  given_on?: string | null;
  due_on?: string | null;
}

export interface ScreeningItem {
  id: string;
  kind: string;
  screened_on: string;
  result?: Record<string, string | number | boolean> | null;
  outcome: "normal" | "follow_up" | "referred";
  follow_up_on?: string | null;
  note?: string | null;
}

export interface DisclosureItem {
  id: string;
  recipient: string;
  categories: string[];
  purpose: string;
  disclosed_by: string;
  at: string;
}

export interface SupplyStockItem {
  id: string;
  name: string;
  category: string;
  unit: string;
  campus_id?: string | null;
  reorder_level: number;
  controlled: boolean;
  on_hand: number;
  expiring_soon: number;
  expired_qty: number;
  below_reorder: boolean;
  next_expiry?: string | null;
}

export interface WelfareReferral {
  id: string;
  referral_no: string;
  student_id: string;
  student_name?: string;
  route: "counselling" | "safeguarding";
  urgency?: string;
  status: string;
  reason?: string;
  created_at: string;
  case_id?: string | null;
}

export interface WelfareCase {
  id: string;
  case_no: string;
  student_id: string;
  student_name?: string;
  campus_id?: string | null;
  kind: "wellbeing" | "counselling" | "safeguarding";
  severity: "low" | "moderate" | "high" | "critical";
  status: string;
  assigned_to?: string | null;
  opened_by?: string | null;
  concern?: string | null;
  escalated_at?: string | null;
  closed_at?: string | null;
  version: number;
  created_at: string;
  visibility?: "full" | "meta";
  followups?: Array<{
    id: string;
    due_on: string;
    purpose?: string | null;
    assigned_to?: string | null;
    status: "open" | "done" | "cancelled";
  }>;
  events?: Array<{
    kind: string;
    actor_user_id: string;
    at: string;
  }>;
}

export interface WelfareCaseNote {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
}

export interface MedicalDesignation {
  id: string;
  user_id: string;
  role: "medical" | "counsellor" | "safeguarding";
  campus_id?: string | null;
  active: boolean;
  user_name?: string | null;
}

export interface MedicalReportResponse {
  report: "visits" | "incidents" | "immunization" | "welfare" | "inventory";
  from: string;
  to: string;
  rows: Array<{ bucket: string; count: number | string }>;
}

export interface AccessLogEntry {
  seq: number;
  at: string;
  actor_user_id: string;
  actor_role: string;
  student_id?: string | null;
  action: string;
  category: string;
  emergency: boolean;
  campus_id?: string | null;
}

export interface ParentNotice {
  id: string;
  student_id: string;
  student_name?: string;
  kind?: string;
  urgency?: string;
  title?: string;
  body?: string;
  status: string;
  created_at?: string;
  delivered_at?: string | null;
  acknowledged_at?: string | null;
}

export interface ParentStudentMedicalView {
  student_id: string;
  blood_group?: string | null;
  height_cm?: number | null;
  weight_kg?: number | null;
  conditions: MedicalCondition[];
  medications: MedicationOrder[];
  immunizations: ImmunizationItem[];
  consents: MedicalConsent[];
  recent_visits: Array<{
    visit_no: string;
    visited_at: string;
    outcome?: string | null;
  }>;
}

/* ---------------- API Client (All 48 M22 Routes) ---------------- */

export const medicalApi = {
  dashboard: () => request<MedicalDashboardData>("/api/v1/medical/dashboard"),
  alerts: (q?: { campus_id?: string; limit?: number; offset?: number }) =>
    request<{ items: HealthAlertStudent[] }>(`/api/v1/medical/alerts${buildQuery(q)}`),
  maintenance: () =>
    request<{ ran: boolean; reason?: string; expired_batches?: number; immunizations_marked_overdue?: number; followup_reminders?: number }>(
      "/api/v1/medical/maintenance",
      { method: "POST", body: JSON.stringify({}) },
    ),

  designations: {
    list: () => request<{ items: MedicalDesignation[] }>("/api/v1/medical/designations"),
    save: (body: { user_id: string; role: "medical" | "counsellor" | "safeguarding"; campus_id?: string | null; action: "grant" | "revoke" }) =>
      request<MedicalDesignation>("/api/v1/medical/designations", { method: "POST", body: JSON.stringify(body) }),
  },

  reports: (q: { report: "visits" | "incidents" | "immunization" | "welfare" | "inventory"; from?: string; to?: string }) =>
    request<MedicalReportResponse>(`/api/v1/medical/reports${buildQuery(q)}`),

  accessLog: (q?: { student_id?: string; actor_id?: string; category?: string; emergency?: string; limit?: number; offset?: number }) =>
    request<{ items: AccessLogEntry[]; limit: number; offset: number }>(`/api/v1/medical/access-log${buildQuery(q)}`),

  student: {
    profile: (studentId: string) =>
      request<StudentMedicalProfileResponse>(`/api/v1/medical/students/${encodeURIComponent(studentId)}/profile`),
    saveProfile: (studentId: string, body: Record<string, unknown>) =>
      request<{ student_id: string; version: number; updated_at: string }>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/profile`,
        { method: "PUT", body: JSON.stringify(body) },
      ),
    alertCard: (studentId: string) =>
      request<EmergencyAlertCard>(`/api/v1/medical/students/${encodeURIComponent(studentId)}/alert-card`),
    saveCondition: (studentId: string, body: Record<string, unknown>) =>
      request<Record<string, unknown>>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/conditions`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    saveContact: (studentId: string, body: Record<string, unknown>) =>
      request<{ id: string; active: boolean }>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/contacts`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    consents: (studentId: string) =>
      request<{ items: MedicalConsent[] }>(`/api/v1/medical/students/${encodeURIComponent(studentId)}/consents`),
    recordConsent: (studentId: string, body: Record<string, unknown>) =>
      request<MedicalConsent>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/consents`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    medications: (studentId: string) =>
      request<{ items: MedicationOrder[] }>(`/api/v1/medical/students/${encodeURIComponent(studentId)}/medications`),
    saveMedication: (studentId: string, body: Record<string, unknown>) =>
      request<{ id: string; name: string; status: string; version: number }>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/medications`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    medicationHistory: (studentId: string, q?: { medication_id?: string; limit?: number; offset?: number }) =>
      request<{ items: MedicationHistoryEntry[] }>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/medication-history${buildQuery(q)}`,
      ),
    documents: (studentId: string) =>
      request<{ items: MedicalDocumentItem[] }>(`/api/v1/medical/students/${encodeURIComponent(studentId)}/documents`),
    linkDocument: (studentId: string, body: Record<string, unknown>) =>
      request<{ id: string; doc_kind: string; document_ref: string }>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/documents`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    screenings: (studentId: string) =>
      request<{ items: ScreeningItem[] }>(`/api/v1/medical/students/${encodeURIComponent(studentId)}/screenings`),
    saveScreening: (studentId: string, body: Record<string, unknown>) =>
      request<{ id: string; kind: string; outcome: string; guardians_notified: number }>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/screenings`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    emergencyAccess: (studentId: string, body: { idempotency_key: string; reason: string }) =>
      request<EmergencyAccessResponse>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/emergency-access`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    disclosures: (studentId: string) =>
      request<{ items: DisclosureItem[] }>(`/api/v1/medical/students/${encodeURIComponent(studentId)}/disclosures`),
    disclose: (studentId: string, body: { recipient: string; categories: string[]; purpose: string }) =>
      request<{ id: string; consent_id: string; at: string }>(
        `/api/v1/medical/students/${encodeURIComponent(studentId)}/disclosures`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  consents: {
    revoke: (consentId: string, reason: string) =>
      request<{ id: string; status: string }>(`/api/v1/medical/consents/${encodeURIComponent(consentId)}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason }),
      }),
  },

  medications: {
    administer: (medicationId: string, body: Record<string, unknown>) =>
      request<{ id: string; administered: boolean; outcome: string; reason?: string; replay: boolean; at: string }>(
        `/api/v1/medical/medications/${encodeURIComponent(medicationId)}/administer`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  visits: {
    list: (q?: { student_id?: string; status?: string; limit?: number; offset?: number }) =>
      request<{ items: ClinicVisit[] }>(`/api/v1/medical/visits${buildQuery(q)}`),
    get: (visitId: string) => request<ClinicVisit>(`/api/v1/medical/visits/${encodeURIComponent(visitId)}`),
    open: (body: Record<string, unknown>) =>
      request<ClinicVisit>("/api/v1/medical/visits", { method: "POST", body: JSON.stringify(body) }),
    update: (visitId: string, body: Record<string, unknown>) =>
      request<ClinicVisit>(`/api/v1/medical/visits/${encodeURIComponent(visitId)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    close: (visitId: string, body: Record<string, unknown>) =>
      request<ClinicVisit & { guardians_notified?: number }>(
        `/api/v1/medical/visits/${encodeURIComponent(visitId)}/close`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  incidents: {
    list: (q?: { student_id?: string; severity?: string; status?: string; limit?: number; offset?: number }) =>
      request<{ items: MedicalIncident[] }>(`/api/v1/medical/incidents${buildQuery(q)}`),
    mine: () => request<{ items: MedicalIncident[] }>("/api/v1/medical/incidents/mine"),
    get: (incidentId: string) => request<MedicalIncident>(`/api/v1/medical/incidents/${encodeURIComponent(incidentId)}`),
    report: (body: Record<string, unknown>) =>
      request<MedicalIncident & { guardians_notified?: number; replay?: boolean }>(
        "/api/v1/medical/incidents",
        { method: "POST", body: JSON.stringify(body) },
      ),
    addEvent: (incidentId: string, body: Record<string, unknown>) =>
      request<MedicalIncident & { event_id?: string; guardians_notified?: number }>(
        `/api/v1/medical/incidents/${encodeURIComponent(incidentId)}/events`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  documents: {
    open: (docId: string) =>
      request<{ id: string; document_ref: string; doc_kind: string; student_id: string }>(
        `/api/v1/medical/documents/${encodeURIComponent(docId)}/open`,
        { method: "POST", body: JSON.stringify({}) },
      ),
    remove: (docId: string) =>
      request<{ id: string; status: string }>(`/api/v1/medical/documents/${encodeURIComponent(docId)}`, {
        method: "DELETE",
      }),
  },

  immunizations: {
    list: (q?: { student_id?: string; status?: string; limit?: number; offset?: number }) =>
      request<{ items: ImmunizationItem[] }>(`/api/v1/medical/immunizations${buildQuery(q)}`),
    save: (body: Record<string, unknown>) =>
      request<{ id: string; vaccine: string; dose_no: number; status: string }>(
        "/api/v1/medical/immunizations",
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  emergency: {
    list: (q?: { limit?: number; offset?: number }) =>
      request<{ items: EmergencyAccessLogEntry[] }>(`/api/v1/medical/emergency-access${buildQuery(q)}`),
  },

  inventory: {
    list: (q?: { expiring_within_days?: number }) =>
      request<{ items: SupplyStockItem[] }>(`/api/v1/medical/inventory${buildQuery(q)}`),
    saveSupply: (body: Record<string, unknown>) =>
      request<{ id: string; name: string; active: boolean }>("/api/v1/medical/inventory/supplies", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    receive: (supplyId: string, body: { batch_no: string; expiry_on: string; qty: number }) =>
      request<{ id: string; batch_no: string; qty_remaining: number; expiry_on?: string; replay?: boolean }>(
        `/api/v1/medical/inventory/supplies/${encodeURIComponent(supplyId)}/receive`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    dispense: (supplyId: string, body: { qty: number }) =>
      request<{ supply_id: string; dispensed: number; on_hand: number }>(
        `/api/v1/medical/inventory/supplies/${encodeURIComponent(supplyId)}/dispense`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    expiryScan: () =>
      request<{ expired_batches: number; immunizations_marked_overdue: number }>(
        "/api/v1/medical/inventory/expiry-scan",
        { method: "POST", body: JSON.stringify({}) },
      ),
  },

  welfare: {
    refer: (body: { student_id: string; route: "counselling" | "safeguarding"; reason: string; urgency?: "routine" | "soon" | "urgent" }) =>
      request<{ id: string; referral_no: string; status: string; urgency?: string; replay?: boolean }>(
        "/api/v1/medical/welfare/referrals",
        { method: "POST", body: JSON.stringify(body) },
      ),
    myReferrals: () => request<{ items: WelfareReferral[] }>("/api/v1/medical/welfare/referrals/mine"),
    referrals: (q?: { status?: string; limit?: number; offset?: number }) =>
      request<{ items: WelfareReferral[] }>(`/api/v1/medical/welfare/referrals${buildQuery(q)}`),
    declineReferral: (referralId: string, note: string) =>
      request<{ id: string; status: string }>(
        `/api/v1/medical/welfare/referrals/${encodeURIComponent(referralId)}/decline`,
        { method: "POST", body: JSON.stringify({ note }) },
      ),
    cases: (q?: { student_id?: string; status?: string; kind?: string; assigned_to?: string; limit?: number; offset?: number }) =>
      request<{ items: WelfareCase[] }>(`/api/v1/medical/welfare/cases${buildQuery(q)}`),
    openCase: (body: Record<string, unknown>) =>
      request<WelfareCase>("/api/v1/medical/welfare/cases", { method: "POST", body: JSON.stringify(body) }),
    getCase: (caseId: string) =>
      request<WelfareCase>(`/api/v1/medical/welfare/cases/${encodeURIComponent(caseId)}`),
    updateCase: (caseId: string, body: Record<string, unknown>) =>
      request<WelfareCase>(`/api/v1/medical/welfare/cases/${encodeURIComponent(caseId)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      }),
    notes: (caseId: string) =>
      request<{ items: WelfareCaseNote[] }>(`/api/v1/medical/welfare/cases/${encodeURIComponent(caseId)}/notes`),
    addNote: (caseId: string, body: string) =>
      request<{ id: string; case_id: string; created_at: string }>(
        `/api/v1/medical/welfare/cases/${encodeURIComponent(caseId)}/notes`,
        { method: "POST", body: JSON.stringify({ body }) },
      ),
    saveFollowup: (caseId: string, body: Record<string, unknown>) =>
      request<{ id: string; due_on: string; status: string }>(
        `/api/v1/medical/welfare/cases/${encodeURIComponent(caseId)}/followups`,
        { method: "POST", body: JSON.stringify(body) },
      ),
    escalate: (caseId: string, reason: string) =>
      request<{ id: string; case_no: string; kind: string; status: string; replay?: boolean }>(
        `/api/v1/medical/welfare/cases/${encodeURIComponent(caseId)}/escalate`,
        { method: "POST", body: JSON.stringify({ reason }) },
      ),
    closeCase: (caseId: string, body: { note: string; expected_version?: number }) =>
      request<{ id: string; status: string; replay?: boolean }>(
        `/api/v1/medical/welfare/cases/${encodeURIComponent(caseId)}/close`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },

  parent: {
    notices: () => request<{ items: ParentNotice[] }>("/api/v1/medical/parent/notices"),
    ackNotice: (noticeId: string) =>
      request<{ id: string; status: string; replay?: boolean }>(
        `/api/v1/medical/parent/notices/${encodeURIComponent(noticeId)}/ack`,
        { method: "POST", body: JSON.stringify({}) },
      ),
    studentView: (studentId: string) =>
      request<ParentStudentMedicalView>(`/api/v1/medical/parent/students/${encodeURIComponent(studentId)}`),
    consent: (
      studentId: string,
      body: {
        kind: "medication_administration" | "emergency_treatment" | "data_sharing" | "screening" | "counselling";
        action: "grant" | "revoke";
        scope?: string;
        valid_to?: string;
      },
    ) =>
      request<{ id?: string; kind?: string; status: string }>(
        `/api/v1/medical/parent/students/${encodeURIComponent(studentId)}/consents`,
        { method: "POST", body: JSON.stringify(body) },
      ),
  },
};
