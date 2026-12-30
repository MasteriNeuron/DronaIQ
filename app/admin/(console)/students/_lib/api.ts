"use client";

export type StudentStatus = "active" | "alumni" | "left" | "transferred" | "graduated" | "withdrawn";
export type ApaarStatus = "not_attempted" | "consented" | "generated" | "verified" | "refused";
export type EnrollmentStatus = "enrolled" | "promoted" | "detained" | "transferred" | "withdrawn";
export type StudentGender = "male" | "female" | "other";
export type BloodGroup = "A+" | "A-" | "B+" | "B-" | "AB+" | "AB-" | "O+" | "O-";
export type StudentCategory = "general" | "obc" | "sc" | "st" | "ews" | "other";
export type GuardianRelationship = "father" | "mother" | "legal_guardian" | "other";
export type CertificateType = "tc" | "bonafide" | "character" | "study" | "achievement" | "migration";
export type PromotionAction = "promote" | "detain" | "graduate";

export const STUDENT_STATUSES: readonly StudentStatus[] = [
  "active",
  "alumni",
  "left",
  "transferred",
  "graduated",
  "withdrawn",
];

export const APAAR_STATUSES: readonly ApaarStatus[] = [
  "not_attempted",
  "consented",
  "generated",
  "verified",
  "refused",
];

export const BLOOD_GROUPS: readonly BloodGroup[] = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
export const CATEGORIES: readonly StudentCategory[] = ["general", "obc", "sc", "st", "ews", "other"];
export const GUARDIAN_RELATIONSHIPS: readonly GuardianRelationship[] = ["father", "mother", "legal_guardian", "other"];
export const CERTIFICATE_TYPES: readonly CertificateType[] = [
  "tc",
  "bonafide",
  "character",
  "study",
  "achievement",
  "migration",
];

export interface StudentEnrollmentRecord {
  id: string;
  student_id: string;
  academic_session_id: string;
  class_id?: string | null;
  section_id: string;
  roll_no: number | null;
  enrollment_status: EnrollmentStatus;
  enrolled_at?: string | null;
  created_at?: string | null;
}

export interface StudentGuardianSummary {
  guardian_id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  relationship: GuardianRelationship;
  is_primary: boolean;
  can_pickup: boolean;
  receives_alerts: boolean;
}

export interface StudentListItem {
  id: string;
  admission_no: string;
  full_name: string;
  class_label: string | null;
  section: string | null;
  dob: string | null;
  gender: StudentGender | null;
  category: StudentCategory | null;
  rte_beneficiary: boolean;
  pen_number: string | null;
  apaar_status: ApaarStatus;
  status: StudentStatus;
  admission_date: string | null;
  enrollment: StudentEnrollmentRecord | null;
}

export interface StudentDetail extends StudentListItem {
  blood_group: BloodGroup | null;
  apaar_id: string | null;
  medical_notes: string | null;
  address_json: Record<string, string> | null;
  created_at?: string | null;
  updated_at?: string | null;
  enrollments: StudentEnrollmentRecord[];
  guardians: StudentGuardianSummary[];
}

export interface AcademicSessionItem {
  id: string;
  name: string;
  starts_on?: string | null;
  ends_on?: string | null;
  status?: string | null;
  is_active?: boolean;
}

export interface AcademicClassItem {
  id: string;
  name: string;
  code?: string | null;
  sort_order?: number | null;
  wing_id?: string | null;
}

export interface AcademicSectionItem {
  id: string;
  name: string;
  class_id: string;
  capacity?: number | null;
  room_no?: string | null;
}

export interface GuardianDirectoryItem {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  occupation?: string | null;
}

export interface IntakeSubmissionItem {
  id: string;
  section_id: string;
  section_label?: string | null;
  status: "submitted" | "verified" | "approved" | "rejected";
  submitted_at: string;
  verified_at?: string | null;
  approved_at?: string | null;
  rejected_at?: string | null;
  rejection_reason?: string | null;
  student_id?: string | null;
  data: Record<string, unknown>;
}

export interface IntakeLinkItem {
  id: string;
  section_id: string;
  expires_at: string;
  created_at: string;
  closed_at?: string | null;
}

export interface PromotionBatchItem {
  id: string;
  from_session_id: string;
  to_session_id: string;
  from_section_id: string;
  promoted_count?: number;
  detained_count?: number;
  graduated_count?: number;
  total_count?: number;
  executed_at: string;
  executed_by?: string | null;
}

export interface PromotionPreviewResult {
  valid: boolean;
  counts: {
    total: number;
    promote: number;
    detain: number;
    graduate: number;
  };
  decisions: Array<{
    student_id: string;
    action: PromotionAction;
    target_class_id?: string;
    target_section_id?: string;
    new_roll_no?: number;
  }>;
}

export interface CertificateRecord {
  id: string;
  certificate_type: CertificateType;
  academic_year_label: string;
  student_ref_id?: string | null;
  serial_no: string | null;
  verification_code: string | null;
  status: "draft" | "pending_approval" | "issued" | "rejected" | "revoked";
  recipient_snapshot_json: {
    full_name: string;
    father_name?: string;
    mother_name?: string;
    admission_no: string;
    class_label: string;
    academic_year: string;
    conduct?: string;
    reason_for_leaving?: string;
  };
  clearances_json?: {
    fee_cleared?: boolean;
    library_cleared?: boolean;
    override_reason?: string;
  } | null;
  rendered_body?: string | null;
  rejection_reason?: string | null;
  revoked_reason?: string | null;
  issued_at?: string | null;
  created_at: string;
}

export interface CredentialRosterItem {
  subject_id: string;
  full_name: string;
  admission_no?: string | null;
  class_label?: string | null;
  section_name?: string | null;
  photo_path?: string | null;
  has_photo?: boolean;
  card_id?: string | null;
  card_status?: string | null;
  card_number?: string | null;
  valid_to?: string | null;
}

export interface CredentialItem {
  id: string;
  subject_type: string;
  subject_id: string;
  card_number?: string | null;
  status: string;
  issued_at?: string | null;
  valid_to?: string | null;
  revoked_at?: string | null;
}

export interface BulkImportJobItem {
  id: string;
  entity: string;
  status: string;
  total_rows?: number | null;
  succeeded_rows?: number | null;
  failed_rows?: number | null;
  created_at: string;
  completed_at?: string | null;
}

export interface BulkImportRunResult {
  dry_run?: boolean;
  total?: number;
  created?: number;
  succeeded?: number;
  failed?: number;
  errors?: Array<{ row?: number; line?: number; message?: string; error?: string }>;
  job_id?: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: string; status?: number };

const ERROR_COPY: Record<string, string> = {
  forbidden: "Your role does not have permission for this action.",
  conflict: "A conflicting record already exists (for example, duplicate admission number or enrollment).",
  not_found: "The requested record was not found. Refresh and try again.",
  section_full: "That section has reached its maximum capacity.",
  tenant_required: "Please re-select your school from the dashboard.",
  unauthenticated: "Your session has expired. Please sign in again.",
  invalid_promotion_plan: "Promotion plan validation failed. Check target class/section assignments.",
  invalid_request: "Please verify all required fields and try again.",
  invalid_json: "Please check the form inputs and try again.",
  payload_too_large: "The uploaded file exceeds the maximum allowed size.",
  server_error: "Something went wrong on the server. Please try again.",
};

export function formatApiError(body: { error?: string; message?: string; issues?: Array<{ path?: string; message?: string }> }): string {
  const issue = body.issues?.[0];
  if (issue?.message) {
    const seg = issue.path ? issue.path.split(".").pop() : undefined;
    const field = seg ? `${seg.replace(/_/g, " ")}: ` : "";
    return `${field}${issue.message}`;
  }
  if (body.message && body.message.length < 180) return body.message;
  const mapped = body.error ? ERROR_COPY[body.error] : undefined;
  if (mapped) return mapped;
  return body.error ? body.error.replace(/_/g, " ") : "Something went wrong. Please try again.";
}

/** Downloads a CSV/XLSX response from an authenticated `/api/v1` export endpoint with `x-tenant-id`. */
export async function downloadApiFile(tenantId: string, path: string, fallbackName: string): Promise<string | null> {
  try {
    const res = await fetch(path, { cache: "no-store", headers: { "x-tenant-id": tenantId } });
    if (!res.ok) return "Download failed. Please check your permissions and try again.";
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fallbackName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return null;
  } catch {
    return "Network error while downloading file.";
  }
}

/**
 * Pure validation helper matching `lib/modules/sis/schemas.ts` DPDP & format constraints.
 * Used both in UI forms and unit tests.
 */
export function validateStudentPayload(input: {
  admission_no?: string;
  full_name: string;
  pen_number?: string | null;
  apaar_status: ApaarStatus;
  apaar_id?: string | null;
  isCreate?: boolean;
}): string | null {
  if (input.isCreate) {
    const adm = (input.admission_no ?? "").trim();
    if (!adm) return "Admission number is required.";
    if (!/^[A-Za-z0-9][A-Za-z0-9/_-]*$/.test(adm) || adm.length > 32) {
      return "Admission number may only contain letters, digits, /, -, and _ (max 32 chars).";
    }
  }
  if (!input.full_name.trim()) return "Student full name is required.";
  const pen = (input.pen_number ?? "").trim();
  if (pen && !/^\d{11}$/.test(pen)) {
    return "PEN (UDISE+ Permanent Education Number) must be exactly 11 digits.";
  }
  const apaar = (input.apaar_id ?? "").trim();
  if (apaar && !/^\d{12}$/.test(apaar)) {
    return "APAAR ID must be exactly 12 digits.";
  }
  if (apaar && input.apaar_status !== "generated" && input.apaar_status !== "verified") {
    return "APAAR ID can only be stored when APAAR status is Generated or Verified.";
  }
  return null;
}

/**
 * Pure helper to build a verified `/api/v1/students` or `/api/v1/exports/students` query string.
 */
export function buildStudentFilterQuery(filters: {
  academic_session_id?: string;
  class_id?: string;
  section_id?: string;
  status?: string;
  apaar_status?: string;
  q?: string;
  limit?: number;
  offset?: number;
}): string {
  const sp = new URLSearchParams();
  if (filters.academic_session_id) sp.set("academic_session_id", filters.academic_session_id);
  if (filters.class_id) sp.set("class_id", filters.class_id);
  if (filters.section_id) sp.set("section_id", filters.section_id);
  if (filters.status) sp.set("status", filters.status);
  if (filters.apaar_status) sp.set("apaar_status", filters.apaar_status);
  if (filters.q?.trim()) sp.set("q", filters.q.trim());
  if (typeof filters.limit === "number") sp.set("limit", String(filters.limit));
  if (typeof filters.offset === "number") sp.set("offset", String(filters.offset));
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

/**
 * Pure helper validating a promotion decision list before hitting `/api/v1/promotion/preview`.
 */
export function validatePromotionDecisions(
  decisions: Array<{
    student_id: string;
    action: PromotionAction;
    target_class_id?: string;
    target_section_id?: string;
  }>,
): string | null {
  if (decisions.length === 0) return "Select at least one student to include in the promotion batch.";
  if (decisions.length > 500) return "A single promotion batch supports at most 500 students.";
  for (const d of decisions) {
    if ((d.action === "promote" || d.action === "detain") && (!d.target_class_id || !d.target_section_id)) {
      return "Every Promote or Detain decision requires both a target class and target section.";
    }
    if (d.action === "graduate" && (d.target_class_id || d.target_section_id)) {
      return "Graduate decisions must not specify a target class or section.";
    }
  }
  return null;
}

export async function apiRequest<T>(tenantId: string, path: string, init?: RequestInit): Promise<ApiResult<T>> {
  try {
    const headers: Record<string, string> = {
      "x-tenant-id": tenantId,
      ...(init?.headers as Record<string, string> | undefined),
    };
    if (!headers["Content-Type"] && !(init?.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(path, { ...init, cache: "no-store", headers });
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string;
      issues?: Array<{ path?: string; message?: string }>;
    } & T;
    if (res.ok) return { ok: true, data: body as T };
    return { ok: false, error: formatApiError(body), status: res.status };
  } catch {
    return { ok: false, error: "Network error. Please check your connection and try again." };
  }
}

export function formatStudentInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "ST";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[parts.length - 1]![0] ?? ""}`.toUpperCase();
}

export function formatDateShort(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
