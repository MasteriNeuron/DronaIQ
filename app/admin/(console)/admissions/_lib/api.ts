export const LEAD_STAGES = [
  "new",
  "contacted",
  "visit_scheduled",
  "visited",
  "applied",
  "enrolled",
  "lost",
] as const;

export const APP_STATUSES = [
  "draft",
  "submitted",
  "under_review",
  "shortlisted",
  "waitlisted",
  "offered",
  "accepted",
  "handoff_pending",
  "enrolled",
  "rejected",
  "withdrawn",
  "cancelled",
] as const;

export const TRANSITION_TARGETS = [
  "under_review",
  "shortlisted",
  "waitlisted",
  "rejected",
  "withdrawn",
] as const;

export const FOLLOWUP_KINDS = ["call", "visit", "message", "task"] as const;

export const CALL_OUTCOMES = [
  "connected",
  "no_answer",
  "busy",
  "voicemail",
  "callback_requested",
  "wrong_number",
] as const;

export const SOURCE_KINDS = [
  "website",
  "walk_in",
  "phone",
  "referral",
  "campaign",
  "event",
  "partner",
  "other",
] as const;

export const FORM_FIELD_TYPES = [
  "text",
  "number",
  "date",
  "select",
  "boolean",
  "long_text",
] as const;

export const GUARDIAN_RELATIONS = [
  "father",
  "mother",
  "guardian",
  "grandparent",
  "sibling",
  "other",
] as const;

export const APPROVAL_ACTIONS = [
  "approve_admission",
  "waive_application_fee",
  "override_capacity",
  "reinstate_application",
] as const;

export const ASSESSMENT_KINDS = [
  "entrance_test",
  "interview",
  "observation",
  "other",
] as const;

export const TIE_BREAKERS = [
  "dob_older",
  "submitted_earlier",
  "application_no",
] as const;

export interface DashboardData {
  leads_by_stage: Record<string, number>;
  leads_by_source: Array<{ source: string; leads: number; applications: number; enrolled: number }>;
  applications_by_status: Record<string, number>;
  counsellor_load: Array<{ user_id: string; open_leads: number }>;
  overdue_followups: number;
  pending_duplicates: number;
  pending_approvals: number;
  seats: Array<{ class_id: string; category: string; seats: number; held: number; waiting: number }>;
  fees: { collected_paise: number; pending_paise: number };
  handoffs: Record<string, number>;
  conversion: { leads: number; applied: number; enrolled: number };
}

export interface LeadSummary {
  id: string;
  parent_name: string;
  phone: string;
  email: string | null;
  child_name: string | null;
  class_applying: string | null;
  stage: string;
  source_id: string | null;
  campaign_id: string | null;
  counsellor_id: string | null;
  created_at: string;
  stage_changed_at: string | null;
  pending_duplicates: number;
  next_follow_up_at: string | null;
}

export interface LeadDetail {
  id: string;
  parent_name: string;
  phone: string;
  email: string | null;
  child_name: string | null;
  class_applying: string | null;
  stage: string;
  counsellor_id: string | null;
  notes: string | null;
  lost_reason: string | null;
  created_at: string;
  history: Array<{ id: string; from_stage: string | null; to_stage: string; note?: string | null; created_at: string }>;
  assignments: Array<{ id: string; assigned_to: string; assigned_by?: string | null; created_at: string }>;
  followups: Array<{
    id: string;
    kind: string;
    title: string;
    due_at: string;
    status: string;
    outcome: string | null;
    assigned_to: string | null;
  }>;
  calls: Array<{
    id: string;
    direction: string;
    outcome: string;
    duration_s: number;
    notes: string | null;
    called_at: string;
  }>;
  duplicates: Array<{
    id: string;
    matched_lead_id?: string;
    duplicate_of?: string;
    status: string;
    reason?: string | null;
  }>;
}

export interface FormFieldDef {
  key: string;
  type: (typeof FORM_FIELD_TYPES)[number];
  label: string;
  required?: boolean;
  options?: string[];
}

export interface FormVersionData {
  id: string;
  version: number;
  status: string;
  fields: FormFieldDef[];
  published_at?: string | null;
}

export interface ApplicationGuardian {
  relationship: (typeof GUARDIAN_RELATIONS)[number];
  full_name: string;
  phone: string;
  email?: string | null;
  occupation?: string | null;
  is_primary?: boolean;
}

export interface ApplicationDetail {
  id: string;
  application_no: string;
  enquiry_id: string | null;
  academic_session_id: string;
  target_class_id: string;
  status: string;
  fee_status?: string;
  applicant_json: { full_name?: string; dob?: string; gender?: string } | null;
  guardians: ApplicationGuardian[];
  history: Array<{ id: string; from_status: string | null; to_status: string; reason?: string | null; created_at: string }>;
  approvals: Array<{
    id: string;
    action: string;
    status: string;
    reason: string;
    requested_by: string;
    requested_at: string;
    decision_note?: string | null;
  }>;
  submissions: Array<{ version: number; form_version_id: string; via: string; created_at: string }>;
  created_at: string;
}

export interface ApplicationDocRow {
  id: string;
  requirement_id: string;
  doc_key?: string;
  label?: string;
  mandatory?: boolean;
  status: string;
  document_ref: string | null;
  reject_reason: string | null;
  waive_reason: string | null;
}

export interface PublicApplicantApplication {
  application_no: string;
  status: string;
  applicant: { full_name?: string; dob?: string; gender?: string } | null;
  target_class_id: string;
  submission_version: number;
  form: { version: number; fields: FormFieldDef[] } | null;
  guardians: ApplicationGuardian[];
}

export class AdmissionsApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "AdmissionsApiError";
    this.status = status;
    this.code = code;
  }
}

export async function admFetch<T>(
  url: string,
  init?: RequestInit & { idempotencyKey?: string; applicantToken?: string },
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.idempotencyKey) headers["idempotency-key"] = init.idempotencyKey;
  if (init?.applicantToken) headers["x-applicant-token"] = init.applicantToken;

  const res = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers,
  });
  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const code = typeof parsed?.error === "string" ? parsed.error : `http_${res.status}`;
    const msg =
      typeof parsed?.message === "string" && parsed.message.trim().length > 0
        ? parsed.message
        : defaultErrorMessage(res.status, code);
    throw new AdmissionsApiError(res.status, code, msg);
  }
  return (parsed ?? {}) as T;
}

function defaultErrorMessage(status: number, code: string): string {
  if (code === "documents_unavailable") {
    return "Document storage (Module 25) is not connected in this environment yet.";
  }
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission for this action (Principal / maker-checker rule may apply).";
  if (status === 404) return "Record or secure link was not found.";
  if (status === 409) return "This action conflicts with the current record state or seat capacity.";
  if (status === 422) return "Please check the required fields and try again.";
  if (status === 429) return "Too many requests. Please wait a few minutes before trying again.";
  if (status === 503) return "Connected external module is temporarily unavailable.";
  return `Request failed (${code}).`;
}

export function canEnrollRole(role: string): boolean {
  return role === "principal" || role === "super_admin";
}

export function validatePhone(phone: string): string | null {
  if (!/^\+?[0-9]{10,15}$/.test(phone.trim())) {
    return "Enter a valid phone number with 10 to 15 digits (e.g. +919876543210).";
  }
  return null;
}

export function validateSnakeKey(key: string): string | null {
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(key.trim())) {
    return "Use lowercase snake_case starting with a letter (2–40 chars).";
  }
  return null;
}

export function validateApplicantToken(token: string): string | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token.trim())) {
    return "Enter the exact 43-character secure application token provided by the school.";
  }
  return null;
}

export function validateMeritWeights(weights: number[]): string | null {
  if (weights.length === 0) return "Add at least one assessment component.";
  const sum = weights.reduce((acc, w) => acc + w, 0);
  if (Math.abs(sum - 100) >= 0.001) {
    return `Assessment weights must total 100% (currently ${sum.toFixed(1)}%).`;
  }
  return null;
}

export function formatPaise(paise: number | null | undefined): string {
  const rupees = (paise ?? 0) / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { dateStyle: "medium" });
}

export function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function humanize(value: string): string {
  return value.replace(/_/g, " ");
}

export function labelOf(map: Record<string, string>, id: string | null | undefined): string {
  if (!id) return "—";
  return map[id] ?? `${id.slice(0, 8)}…`;
}
