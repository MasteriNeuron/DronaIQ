import type { Insight, InsightRun } from "@/lib/modules/family-guardian/insights";

export const FAM_CATEGORIES = [
  "attendance",
  "results",
  "report_cards",
  "fees",
  "health",
  "timetable",
  "homework",
  "communications",
  "transport",
  "emergency",
  "pickup",
] as const;

export type FamCategory = (typeof FAM_CATEGORIES)[number];

export const FAM_RELATIONSHIPS = [
  "father",
  "mother",
  "legal_guardian",
  "grandparent",
  "sibling",
  "relative",
  "foster",
  "step_parent",
  "other",
] as const;

export type FamRelationship = (typeof FAM_RELATIONSHIPS)[number];

export const FAM_EVIDENCE_KINDS = [
  "birth_certificate",
  "adoption_deed",
  "court_order",
  "guardianship_certificate",
  "affidavit",
  "government_id",
  "school_record",
  "other",
] as const;

export const FAM_ORDER_KINDS = [
  "court_order",
  "mediation_agreement",
  "school_policy",
  "police_directive",
  "other",
] as const;

export const FAM_RESTRICTION_KINDS = [
  "no_contact",
  "no_pickup",
  "supervised_pickup",
  "no_info_access",
  "no_portal",
  "category_block",
] as const;

export const FAM_ID_PROOF_KINDS = [
  "aadhaar_last4",
  "driving_licence",
  "voter_id",
  "passport",
  "school_issued",
  "other",
] as const;

export const FAM_CASE_KINDS = [
  "relationship_dispute",
  "custody_dispute",
  "safeguarding_concern",
  "identity_conflict",
] as const;

export const FAM_CHANNELS = ["sms", "whatsapp", "email", "push", "in_app"] as const;

export const FAM_STUDENT_RELATIONS = ["sibling", "half_sibling", "step_sibling", "twin", "cousin"] as const;

export interface DirectoryStudent {
  id: string;
  full_name: string;
  admission_no: string | null;
  status: string;
}

export interface DirectoryGuardian {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  occupation: string | null;
  user_id: string | null;
  status: string;
  updated_at?: string | null;
}

export interface FamilyReport {
  contract: string;
  links_by_status: Record<string, number>;
  pending_verifications_over_7_days: number;
  active_students_without_verified_guardian: number;
  active_students_without_primary_guardian: number;
  restricted_links: number;
  active_custody_orders: number;
  open_cases: Record<string, number>;
  consent_by_purpose: Record<string, { granted: number; revoked: number; denied: number; expiring_soon: number }>;
  pending_consent_requests: number;
  unacknowledged_notices: Record<string, number>;
  open_duplicate_candidates: number;
  pickup_persons_active: number;
  portal_denials_last_7_days: Record<string, number>;
}

export type FamilyInsight = Insight;
export type FamilyInsightRun = InsightRun;

export interface GuardianLinkRow {
  id: string;
  student_id: string;
  guardian_id: string;
  relationship: string;
  verification_status: string;
  verified_via: string | null;
  verified_at: string | null;
  is_primary: boolean;
  is_secondary: boolean;
  access_state: string;
  can_pickup: boolean;
  receives_alerts: boolean;
  can_consent: boolean;
  version: number;
  created_at: string;
}

export interface EvidenceRow {
  id: string;
  link_id: string;
  kind: string;
  sha256: string;
  size_bytes: number | null;
  mime_type: string | null;
  status: string;
  submitted_by: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface AccessGrantRow {
  id?: string;
  link_id: string;
  category: FamCategory;
  allowed: boolean;
  valid_until: string | null;
  updated_at?: string;
}

export interface LinkEventRow {
  id: string;
  link_id: string;
  event_type: string;
  note: string | null;
  actor_user_id: string | null;
  created_at: string;
}

export interface AccessLogRow {
  id: string;
  student_id: string;
  guardian_id: string;
  category: string;
  purpose: string;
  decision: string;
  reason: string | null;
  created_at: string;
}

export interface CustodyOrderRow {
  id: string;
  student_id: string;
  order_kind: string;
  order_ref: string;
  issued_by: string;
  effective_from: string;
  effective_to: string | null;
  status: string;
  summary: string;
  created_at: string;
}

export interface CustodyRestrictionRow {
  id: string;
  order_id: string;
  guardian_id: string;
  kind: string;
  categories: string[];
  blocks_emergency: boolean;
  note: string | null;
  created_at: string;
}

export interface FamilyCaseRow {
  id: string;
  kind: string;
  student_id: string;
  guardian_id: string | null;
  link_id: string | null;
  severity: string;
  status: string;
  protective_hold: boolean;
  summary: string;
  created_at: string;
  resolved_at: string | null;
}

export interface HouseholdRow {
  id: string;
  name: string;
  status?: string;
  created_at: string;
}

export interface HouseholdMemberRow {
  id: string;
  household_id: string;
  student_id: string | null;
  guardian_id: string | null;
  created_at: string;
}

export interface StudentRelationRow {
  id: string;
  student_a: string;
  student_b: string;
  kind: string;
  created_at: string;
}

export interface EmergencyContactRow {
  id: string;
  student_id: string;
  full_name: string;
  phone: string;
  relationship: string;
  priority: number;
  guardian_id?: string | null;
  notes?: string | null;
  status?: string;
}

export interface PickupPersonRow {
  id: string;
  student_id: string;
  guardian_id?: string | null;
  person_name: string;
  relationship: string;
  id_proof_kind?: string;
  valid_from: string | null;
  valid_to: string;
  status: string;
  created_at?: string;
}

export interface ConsentNoticeRow {
  id: string;
  purpose: string;
  version: number;
  title: string;
  summary: string;
  scope_kind: string;
  status: string;
  validity_days: number | null;
  created_at: string;
}

export interface ConsentRequestRow {
  id: string;
  student_id: string;
  guardian_id: string | null;
  purpose: string;
  scope_ref: string | null;
  status: string;
  expires_at: string;
  created_at: string;
}

export interface ConsentLedgerRow {
  id: string;
  student_id: string;
  guardian_id: string | null;
  purpose: string;
  scope_ref: string | null;
  notice_version: number;
  decision: string;
  method: string;
  valid_from: string;
  valid_until: string | null;
  receipt_hash: string;
  created_at: string;
}

export interface DispatchRow {
  id: string;
  student_id: string;
  guardian_id: string;
  kind: string;
  category?: string;
  template_key: string;
  status: string;
  ack_state: string;
  ack_deadline: string | null;
  acked_at: string | null;
  attempts?: number;
  created_at: string;
}

export interface DuplicateCandidateRow {
  id: string;
  kind: string;
  left_id: string;
  right_id: string;
  score: number;
  status: string;
  reasons?: unknown;
  created_at: string;
}

export interface MergeRequestRow {
  id: string;
  kind: string;
  survivor_id: string;
  merged_id: string;
  reason: string;
  status: string;
  created_at: string;
}

export interface AdapterRow {
  adapter_key: string;
  status: string;
  contract_version: string;
  note: string | null;
  updated_at?: string;
}

export interface MyChildRow {
  student_id: string;
  link_id: string;
  relationship: string;
  designation: "primary" | "secondary" | "none";
  categories: FamCategory[];
}

export interface MyConsentStateRow {
  purpose: string;
  scope_ref: string | null;
  status: string;
  valid_until: string | null;
  notice_version: number;
  updated_at: string;
}

export interface MyAccessHistoryRow {
  student_id: string;
  category: string;
  purpose: string;
  decision: string;
  created_at: string;
}

export const CONTACT_CHANGE_STATUSES = [
  "pending_approval",
  "awaiting_verification",
  "activated",
  "rejected",
  "cancelled",
  "expired",
] as const;

export type ContactChangeStatus = (typeof CONTACT_CHANGE_STATUSES)[number];
export type ContactChangeField = "phone" | "email";

export interface ContactChangeRow {
  id: string;
  guardian_id: string;
  field: ContactChangeField;
  old_value: string | null;
  new_value: string;
  reason: string | null;
  status: ContactChangeStatus;
  requested_by: string | null;
  requested_at: string;
  expires_at: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note?: string | null;
  code_expires_at?: string | null;
  verify_attempts: number;
  activated_at: string | null;
  base_updated_at?: string | null;
  guardian_updated_at: string | null;
}

export interface ContactChangeEvent {
  id: string;
  kind: string;
  actor_user_id: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export interface ContactChangeDetail extends ContactChangeRow {
  events: ContactChangeEvent[];
}

export interface ContactVerifyResult {
  verified: boolean;
  status?: ContactChangeStatus;
  change_id?: string;
  reason?: "expired" | "too_many_attempts" | "mismatch" | string;
  attempts_left?: number;
}

export const MAX_VERIFY_ATTEMPTS = 5;

export class FamilyApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "FamilyApiError";
    this.status = status;
    this.code = code;
  }
}

export async function famFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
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
    throw new FamilyApiError(res.status, code, msg);
  }
  return (parsed ?? {}) as T;
}

function defaultErrorMessage(status: number, code: string): string {
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission for this action (maker-checker or Principal-only rule may apply).";
  if (status === 404) return "Requested record was not found.";
  if (status === 409) return "This action conflicts with the current record state or requires a different approver.";
  if (status === 422) return "Please check the input fields and try again.";
  return `Request failed (${code}).`;
}

export function isPrincipalRole(role: string): boolean {
  return role === "principal" || role === "super_admin";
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

export function validateIndianPhone(phone: string): string | null {
  const v = phone.trim();
  if (!v) return null;
  if (!/^\+91[6-9][0-9]{9}$/.test(v)) return "Use +91 followed by a 10-digit Indian mobile number (e.g. +919876543210).";
  return null;
}

export function validateE164Phone(phone: string): string | null {
  if (!/^\+[1-9][0-9]{7,14}$/.test(phone.trim())) return "Enter a valid international phone number (e.g. +919876543210).";
  return null;
}

export function validatePrivateStorageKey(ref: string): string | null {
  const v = ref.trim();
  if (v.length < 3 || v.length > 300) return "Storage key must be 3–300 characters.";
  if (/^(https?:|data:|\/)/i.test(v) || v.includes("..")) {
    return "Must be a private storage key (no http://, https://, leading slash, or '..').";
  }
  return null;
}

export function validateSha256(hash: string): string | null {
  if (!/^[0-9a-f]{64}$/.test(hash.trim())) return "Must be a 64-character lowercase hexadecimal SHA-256 hash.";
  return null;
}

export function makeIdempotencyKey(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now()}-${rand}`;
}

export function remainingVerifyAttempts(verifyAttempts: number): number {
  return Math.max(0, MAX_VERIFY_ATTEMPTS - Math.max(0, Math.floor(verifyAttempts)));
}

/** Enforces maker-checker in UI: only pending requests not created by the current principal may be decided. */
export function canDecideContactChange(
  req: { status: string; requested_by: string | null | undefined },
  currentUserId: string,
): { allowed: boolean; reason?: string } {
  if (req.status !== "pending_approval") {
    return { allowed: false, reason: `Request is already ${req.status.replace(/_/g, " ")}.` };
  }
  if (req.requested_by && req.requested_by === currentUserId) {
    return { allowed: false, reason: "You requested this change. A different Principal must approve or reject it." };
  }
  return { allowed: true };
}

export function canCancelContactChange(status: string): boolean {
  return status === "pending_approval" || status === "awaiting_verification";
}

export function validateContactChangeInput(input: {
  field: ContactChangeField;
  new_value: string;
  reason: string;
}): string | null {
  const val = input.new_value.trim();
  const reason = input.reason.trim();
  if (input.field === "phone") {
    if (!/^\+91[6-9][0-9]{9}$/.test(val)) {
      return "Enter a valid Indian mobile number starting with +91 (e.g. +919876543210).";
    }
  } else {
    if (val.length < 5 || val.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(val)) {
      return "Enter a valid email address.";
    }
  }
  if (reason.length < 5 || reason.length > 300) {
    return "A mandatory reason of 5–300 characters is required.";
  }
  return null;
}

export function validateSixDigitCode(code: string): boolean {
  return /^[0-9]{6}$/.test(code.trim());
}

export function labelOf(map: Record<string, string>, id: string | null | undefined): string {
  if (!id) return "—";
  return map[id] ?? `${id.slice(0, 8)}…`;
}

export function humanize(value: string): string {
  return value.replace(/_/g, " ");
}
