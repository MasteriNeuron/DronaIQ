/**
 * Module 34 — Special Education & Safeguarding API Client
 *
 * Strictly bound to backend routes under /api/v1/student-support/** and /api/v1/safeguarding/**.
 * Security invariants preserved on the client (authoritatively enforced by PostgreSQL/RPCs):
 * - No diagnosis, disorder, ICD-10, or medical condition field exists anywhere.
 * - No implicit access from school roles (principal/admin/teacher): capabilities come only from sp_duties.
 * - Safeguarding case lists never include narrative, student identity, or reporter identity.
 * - Break-glass ("glass") access is strictly read-only, single-case, and 1–4 hours.
 * - Reports suppress counts < 5 as "<5" and never expose case narratives.
 */

export const DUTY_ROLES = [
  "support_coordinator",
  "special_educator",
  "counsellor",
  "safeguarding_lead",
  "safeguarding_officer",
  "support_auditor",
  "safeguarding_auditor",
] as const;
export type DutyRole = (typeof DUTY_ROLES)[number];

export const OPTION_KINDS = [
  "need_category",
  "accommodation_category",
  "concern_category",
  "risk_level",
] as const;
export type OptionKind = (typeof OPTION_KINDS)[number];

export const PROFILE_STATUSES = ["active", "paused", "closed"] as const;
export type ProfileStatus = (typeof PROFILE_STATUSES)[number];

export const PARTICIPANT_ROLES = [
  "special_educator",
  "teacher",
  "support_staff",
  "counsellor",
] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];

export const PLAN_STATUSES = [
  "draft",
  "pending_approval",
  "approved",
  "superseded",
  "archived",
] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export const PLAN_ITEM_KINDS = [
  "goal",
  "objective",
  "intervention",
  "instruction",
] as const;
export type PlanItemKind = (typeof PLAN_ITEM_KINDS)[number];

export const PROGRESS_RATINGS = [
  "not_started",
  "emerging",
  "progressing",
  "achieved",
  "not_working",
] as const;
export type ProgressRating = (typeof PROGRESS_RATINGS)[number];

export const ACCOMMODATION_KINDS = [
  "classroom",
  "material",
  "assistive",
  "communication",
  "timetable",
  "exam",
  "other",
] as const;
export type AccommodationKind = (typeof ACCOMMODATION_KINDS)[number];

export const CONSENT_PURPOSES = [
  "plan_participation",
  "share_with_teachers",
  "assessment_documents",
  "progress_updates",
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export const REFERRAL_TARGET_ROLES = [
  "special_educator",
  "counsellor",
  "support_coordinator",
] as const;
export type ReferralTargetRole = (typeof REFERRAL_TARGET_ROLES)[number];

export const REFERRAL_STATUSES = [
  "submitted",
  "accepted",
  "rejected",
  "completed",
  "withdrawn",
] as const;
export type ReferralStatus = (typeof REFERRAL_STATUSES)[number];

export const SUPPORT_DOC_REF_TYPES = [
  "profile",
  "plan",
  "referral",
  "meeting",
] as const;
export type SupportDocRefType = (typeof SUPPORT_DOC_REF_TYPES)[number];

export const SUPPORT_DOC_KINDS = [
  "plan_document",
  "assessment",
  "consent_record",
  "referral_document",
  "meeting_record",
] as const;
export type SupportDocKind = (typeof SUPPORT_DOC_KINDS)[number];

export const CASE_DOC_KINDS = [
  "evidence",
  "attachment",
  "meeting_record",
  "referral_document",
] as const;
export type CaseDocKind = (typeof CASE_DOC_KINDS)[number];

export const CASE_STATUSES = [
  "new",
  "triaged",
  "open",
  "escalated",
  "closed",
] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const URGENCY_LEVELS = ["routine", "urgent", "immediate"] as const;
export type UrgencyLevel = (typeof URGENCY_LEVELS)[number];

export const TRIAGE_REASONS = [
  "initial_triage",
  "risk_assessed",
  "urgent_concern",
  "new_information",
  "review_required",
] as const;
export type TriageReason = (typeof TRIAGE_REASONS)[number];

export const ASSIGN_REASONS = [
  "lead_assigned",
  "lead_changed",
  "conflict_of_interest",
] as const;
export type AssignReason = (typeof ASSIGN_REASONS)[number];

export const ESCALATE_REASONS = [
  "urgent_concern",
  "threshold_met",
  "external_referral_needed",
  "review_required",
] as const;
export type EscalateReason = (typeof ESCALATE_REASONS)[number];

export const CLOSE_REASONS = [
  "actions_complete",
  "no_further_action",
] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];

export const REOPEN_REASONS = [
  "new_information",
  "review_required",
] as const;
export type ReopenReason = (typeof REOPEN_REASONS)[number];

export const ENTRY_KINDS = [
  "observation",
  "disclosure",
  "follow_up",
  "action_taken",
  "referral",
  "review_outcome",
  "meeting",
  "triage_note",
  "concern_statement",
] as const;
export type EntryKind = (typeof ENTRY_KINDS)[number];

export const ENTRY_SOURCES = [
  "student",
  "guardian",
  "staff",
  "other_permitted",
  "unknown",
] as const;
export type EntrySource = (typeof ENTRY_SOURCES)[number];

export type CaseAccessLevel = "lead" | "work" | "read" | "glass";
export type SuppressedCount = number | "<5";

export interface MyDuty {
  role: DutyRole;
  campus_id: string | null;
}

export interface DutyRecord {
  id: string;
  user_id: string;
  role: DutyRole;
  campus_id: string | null;
  status: "active" | "ended";
  granted_by: string | null;
  ended_by: string | null;
  ended_at: string | null;
  created_at: string;
}

export interface SpOption {
  id: string;
  kind: OptionKind;
  code: string;
  name: string;
  rank: number;
  active: boolean;
}

export interface SupportParticipant {
  id: string;
  user_id: string;
  role: ParticipantRole;
}

export interface SupportProfileFull {
  id: string;
  student_id: string;
  student_name: string | null;
  class_label: string | null;
  campus_id: string | null;
  status: ProfileStatus;
  need_category_ids: string[];
  support_summary: string | null;
  communication_preferences: string | null;
  learning_preferences: string | null;
  teaching_strategies: string | null;
  review_due: string | null;
  lead_user_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  participants?: SupportParticipant[];
}

export interface TeacherAccommodationSummary {
  id: string;
  kind: AccommodationKind;
  instruction: string;
  effective_from: string;
  effective_to: string | null;
}

export interface SupportProfileTeacherSummary {
  id: string;
  student_id: string;
  student_name: string | null;
  class_label: string | null;
  status: ProfileStatus;
  communication_preferences: string | null;
  learning_preferences: string | null;
  teaching_strategies: string | null;
  accommodations: TeacherAccommodationSummary[];
  instructions: Array<{ id: string; body: string }>;
}

export type SupportProfileView = SupportProfileFull | SupportProfileTeacherSummary;

export function isTeacherSummaryProfile(
  profile: SupportProfileView | null | undefined,
): profile is SupportProfileTeacherSummary {
  if (!profile) return false;
  return !("need_category_ids" in profile) && "instructions" in profile;
}

export interface SupportPlanSummary {
  id: string;
  profile_id: string;
  version_no: number;
  parent_plan_id: string | null;
  status: PlanStatus;
  effective_from: string;
  effective_to: string | null;
  review_date: string | null;
  summary: string | null;
  created_by: string;
  approved_by: string | null;
  approved_at: string | null;
  decision_note: string | null;
}

export interface SupportPlanItem {
  id: string;
  kind: PlanItemKind;
  body: string;
  measure: string | null;
  owner_user_id: string | null;
  target_date: string | null;
  guardian_visible: boolean;
  sort_order: number;
}

export interface SupportProgressEntry {
  id: string;
  item_id: string | null;
  note: string;
  rating: ProgressRating | null;
  recorded_by: string;
  recorded_on: string;
}

export interface SupportPlanDetail extends SupportPlanSummary {
  items: SupportPlanItem[];
  progress?: SupportProgressEntry[];
}

export interface AccommodationRecord {
  id: string;
  profile_id: string;
  category_id: string | null;
  kind: AccommodationKind;
  instruction: string;
  effective_from: string;
  effective_to: string | null;
  status: "requested" | "approved" | "rejected" | "withdrawn" | "expired";
  requested_by: string;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SupportMeeting {
  id: string;
  profile_id: string;
  plan_id: string | null;
  scheduled_at: string;
  guardians_invited: boolean;
  calendar_ref: string | null;
  status: "scheduled" | "held" | "cancelled";
  outcome: string | null;
  created_by: string;
  created_at: string;
}

export interface ConsentCurrentRow {
  guardian_id: string;
  purpose: ConsentPurpose;
  granted: boolean;
  source: "guardian" | "staff_on_behalf";
  occurred_at: string;
}

export interface ConsentsPayload {
  current: ConsentCurrentRow[];
  history_count: number;
}

export interface GuardianViewPayload {
  profile_id: string;
  has_plan: boolean;
  progress_updates_consent: boolean;
  review_date: string | null;
  goals: Array<{ id: string; kind: PlanItemKind; body: string; measure: string | null }>;
  progress: Array<{ note: string; rating: ProgressRating | null; recorded_on: string }>;
  meetings: Array<{ id: string; scheduled_at: string; status: string }>;
  consents: Array<{ purpose: ConsentPurpose; granted: boolean }>;
}

export interface SupportReferral {
  id: string;
  campus_id: string | null;
  student_id: string;
  student_name?: string | null;
  profile_id: string | null;
  to_role: ReferralTargetRole;
  reason: string;
  urgency: "routine" | "urgent";
  status: ReferralStatus;
  referred_by: string;
  assigned_to: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_note: string | null;
  handover_note: string | null;
  created_at: string;
  updated_at: string;
  replayed?: boolean;
}

export interface SupportTask {
  id: string;
  referral_id: string | null;
  plan_id: string | null;
  title: string;
  assigned_to: string;
  due_on: string | null;
  status: "open" | "done" | "cancelled";
  created_by: string;
  completed_at: string | null;
  created_at: string;
}

export interface LinkedDocument {
  id: string;
  document_id: string;
  kind: string;
  linked_at: string;
}

export interface SupportReport {
  active_profiles: SuppressedCount;
  active_plans: SuppressedCount;
  reviews_due: SuppressedCount;
  accommodations_by_kind: Record<string, SuppressedCount>;
  referrals_by_status: Record<string, SuppressedCount>;
  median_hours_to_referral_decision: number | null;
  overdue_tasks: SuppressedCount;
}

export interface SupportAuditRow {
  id: string;
  occurred_at: string;
  action: string;
  actor_user_id: string | null;
  campus_id: string | null;
  student_id: string | null;
  ref_type: string | null;
  ref_id: string | null;
}

export interface ConcernReceipt {
  case_no: string;
  received: boolean;
  replayed?: boolean;
}

export interface SafeguardingCaseSummary {
  id: string;
  case_no: string;
  campus_id: string | null;
  status: CaseStatus;
  urgency: UrgencyLevel;
  category_id: string | null;
  risk_level_id: string | null;
  lead_user_id: string | null;
  review_date: string | null;
  reporter_kind: string;
  reopened_count: number;
  version: number;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  your_access: CaseAccessLevel;
  acknowledged: boolean;
}

export interface SafeguardingEntry {
  id: string;
  kind: EntryKind | "correction";
  source: EntrySource;
  body: string;
  corrects_entry_id: string | null;
  author_user_id: string;
  created_at: string;
}

export interface SafeguardingDecision {
  id: string;
  kind: string;
  reason_code: string;
  from_status: string | null;
  to_status: string | null;
  note: string | null;
  decided_by: string;
  created_at: string;
}

export interface SafeguardingAction {
  id: string;
  body: string;
  owner_user_id: string;
  due_on: string;
  status: "open" | "done" | "cancelled";
  completed_at: string | null;
}

export interface SafeguardingCaseAccess {
  id: string;
  user_id: string;
  role: "investigator" | "reviewer";
  expires_at: string | null;
}

export interface SafeguardingCaseDetail extends SafeguardingCaseSummary {
  student_id: string | null;
  closure_reason: string | null;
  m22_referral_id: string | null;
  reporter_user_id?: string | null;
  entries: SafeguardingEntry[];
  decisions: SafeguardingDecision[];
  actions: SafeguardingAction[];
  access?: SafeguardingCaseAccess[];
  acknowledgements: Array<{ user_id: string; acknowledged_at: string }>;
}

export interface PendingBreakGlass {
  id: string;
  case_id: string;
  user_id: string;
  reason: string;
  expires_at: string;
  created_at: string;
}

export interface SafeguardingReport {
  by_status: Record<string, SuppressedCount>;
  by_urgency: Record<string, SuppressedCount>;
  overdue_actions: SuppressedCount;
  reviews_due: SuppressedCount;
  escalated_open: SuppressedCount;
  closed_total: SuppressedCount;
  median_hours_to_triage: number | null;
}

export interface SafeguardingAuditRow {
  id: string;
  occurred_at: string;
  action: string;
  actor_user_id: string | null;
  actor_role: string | null;
  campus_id: string | null;
  case_id: string | null;
  ref_type: string | null;
  meta: Record<string, unknown>;
}

export interface M34Capabilities {
  duties: MyDuty[];
  roles: DutyRole[];
  // Student support
  isSupportCoordinator: boolean;
  isSpecialEducator: boolean;
  isCounsellor: boolean;
  isSupportAuditor: boolean;
  hasAnySupportDuty: boolean;
  canCreateProfiles: boolean;
  canApprovePlansAndAccommodations: boolean;
  canRecordConsentOnBehalf: boolean;
  canAssignReferrals: boolean;
  canViewSupportReports: boolean;
  canViewSupportAudit: boolean;
  canEditSupportOptions: boolean;
  // Safeguarding (strictly isolated)
  isSafeguardingLead: boolean;
  isSafeguardingOfficer: boolean;
  isSafeguardingAuditor: boolean;
  hasAnySafeguardingDuty: boolean;
  canManageSafeguardingCases: boolean;
  canLeadSafeguarding: boolean;
  canReviewBreakGlass: boolean;
  canViewSafeguardingReports: boolean;
  canViewSafeguardingAudit: boolean;
  canEditSafeguardingOptions: boolean;
}

export function deriveM34Capabilities(duties: MyDuty[]): M34Capabilities {
  const roles = Array.from(new Set(duties.map((d) => d.role)));
  const has = (r: DutyRole) => roles.includes(r);

  const isSupportCoordinator = has("support_coordinator");
  const isSpecialEducator = has("special_educator");
  const isCounsellor = has("counsellor");
  const isSupportAuditor = has("support_auditor");
  const hasAnySupportDuty =
    isSupportCoordinator || isSpecialEducator || isCounsellor || isSupportAuditor;

  const isSafeguardingLead = has("safeguarding_lead");
  const isSafeguardingOfficer = has("safeguarding_officer");
  const isSafeguardingAuditor = has("safeguarding_auditor");
  const hasAnySafeguardingDuty =
    isSafeguardingLead || isSafeguardingOfficer || isSafeguardingAuditor;

  return {
    duties,
    roles,
    isSupportCoordinator,
    isSpecialEducator,
    isCounsellor,
    isSupportAuditor,
    hasAnySupportDuty,
    canCreateProfiles: isSupportCoordinator || isSpecialEducator || isCounsellor,
    canApprovePlansAndAccommodations: isSupportCoordinator,
    canRecordConsentOnBehalf: isSupportCoordinator,
    canAssignReferrals: isSupportCoordinator,
    canViewSupportReports: isSupportCoordinator || isSupportAuditor,
    canViewSupportAudit: isSupportAuditor,
    canEditSupportOptions: isSupportCoordinator,
    isSafeguardingLead,
    isSafeguardingOfficer,
    isSafeguardingAuditor,
    hasAnySafeguardingDuty,
    canManageSafeguardingCases: isSafeguardingLead || isSafeguardingOfficer,
    canLeadSafeguarding: isSafeguardingLead,
    canReviewBreakGlass: isSafeguardingLead || isSafeguardingAuditor,
    canViewSafeguardingReports: isSafeguardingLead || isSafeguardingAuditor,
    canViewSafeguardingAudit: isSafeguardingAuditor,
    canEditSafeguardingOptions: isSafeguardingLead,
  };
}

/**
 * Mirrors backend private.sg_high:
 * A case is high-priority if urgency !== "routine" OR its risk_level has rank >= 70.
 * High-priority cases can only be closed by a safeguarding lead.
 */
export function isHighPriorityCase(
  caseItem: Pick<SafeguardingCaseSummary, "urgency" | "risk_level_id">,
  riskLevels: SpOption[],
): boolean {
  if (caseItem.urgency !== "routine") return true;
  if (!caseItem.risk_level_id) return false;
  const opt = riskLevels.find((o) => o.id === caseItem.risk_level_id);
  return Boolean(opt && opt.rank >= 70);
}

export function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const raw = `${prefix}-${rand}`;
  return raw.slice(0, 100);
}

/**
 * Formula-safe CSV serializer for aggregate reports ONLY.
 * Prevents spreadsheet formula injection (=, +, -, @, tab, CR) and preserves "<5" suppression verbatim.
 */
export function toFormulaSafeCsv(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
): string {
  const esc = (val: string | number | boolean | null | undefined): string => {
    if (val === null || val === undefined) return "";
    let s = String(val);
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  return [headers.map(esc).join(","), ...rows.map((r) => r.map(esc).join(","))].join("\r\n");
}

export class M34ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function req<T>(
  url: string,
  init?: RequestInit & { query?: Record<string, string | number | undefined | null> },
): Promise<T> {
  let fullUrl = url;
  if (init?.query) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(init.query)) {
      if (v !== undefined && v !== null && String(v).trim() !== "") {
        sp.set(k, String(v));
      }
    }
    const qs = sp.toString();
    if (qs) fullUrl += `?${qs}`;
  }

  const res = await fetch(fullUrl, {
    ...init,
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });

  if (!res.ok) {
    let code = `http_${res.status}`;
    let message =
      res.status === 403
        ? "Not permitted."
        : res.status === 404
          ? "Record not found or outside your authorised scope."
          : res.status === 409
            ? "State conflict or stale version. Please reload and try again."
            : `Request failed (${res.status}).`;
    try {
      const body = (await res.json()) as { error?: { code?: string; message?: string }; message?: string };
      if (body?.error?.code) code = body.error.code;
      if (body?.error?.message) message = body.error.message;
      else if (body?.message) message = body.message;
    } catch {
      // Keep plain safe message
    }
    throw new M34ApiError(res.status, code, message);
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const SUP = "/api/v1/student-support";
const SG = "/api/v1/safeguarding";

export const m34SupportApi = {
  // Duties & Options
  myDuties: () => req<MyDuty[]>(`${SUP}/duties/me`),
  listDuties: () => req<DutyRecord[]>(`${SUP}/duties`),
  assignDuty: (body: { user_id: string; role: DutyRole; campus_id?: string | null }) =>
    req<DutyRecord>(`${SUP}/duties`, { method: "POST", body: JSON.stringify(body) }),
  endDuty: (id: string) =>
    req<DutyRecord>(`${SUP}/duties/${encodeURIComponent(id)}`, { method: "DELETE" }),
  listOptions: (kind: OptionKind) =>
    req<SpOption[]>(`${SUP}/options`, { query: { kind } }),
  saveOption: (body: {
    id?: string;
    kind: OptionKind;
    code?: string;
    name: string;
    rank?: number;
    active?: boolean;
  }) => req<SpOption>(`${SUP}/options`, { method: "POST", body: JSON.stringify(body) }),

  // Support Profiles
  listProfiles: (query?: { status?: ProfileStatus; campus_id?: string; limit?: number; offset?: number }) =>
    req<SupportProfileView[]>(`${SUP}/profiles`, { query }),
  createProfile: (body: {
    student_id: string;
    need_category_ids?: string[];
    support_summary?: string;
    communication_preferences?: string;
    learning_preferences?: string;
    teaching_strategies?: string;
    review_due?: string;
  }) => req<SupportProfileFull>(`${SUP}/profiles`, { method: "POST", body: JSON.stringify(body) }),
  getProfile: (id: string) =>
    req<SupportProfileView>(`${SUP}/profiles/${encodeURIComponent(id)}`),
  updateProfile: (
    id: string,
    body: {
      need_category_ids?: string[];
      support_summary?: string | null;
      communication_preferences?: string | null;
      learning_preferences?: string | null;
      teaching_strategies?: string | null;
      review_due?: string | null;
      expected_version?: number;
    },
  ) =>
    req<SupportProfileFull>(`${SUP}/profiles/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  setProfileStatus: (id: string, body: { status: ProfileStatus; reason?: string }) =>
    req<SupportProfileFull>(`${SUP}/profiles/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  setParticipant: (
    profileId: string,
    body: { user_id: string; role: ParticipantRole; remove?: boolean },
  ) =>
    req<SupportParticipant>(`${SUP}/profiles/${encodeURIComponent(profileId)}/participants`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),

  // Individual Support Plans (versioned)
  listPlans: (profileId: string) =>
    req<SupportPlanSummary[]>(`${SUP}/profiles/${encodeURIComponent(profileId)}/plans`),
  createPlan: (
    profileId: string,
    body: {
      effective_from?: string;
      effective_to?: string | null;
      review_date?: string;
      summary?: string;
      copy_current?: boolean;
      items?: Array<{
        kind: PlanItemKind;
        body: string;
        measure?: string;
        owner_user_id?: string;
        target_date?: string;
        guardian_visible?: boolean;
        sort_order?: number;
      }>;
    },
  ) =>
    req<SupportPlanDetail>(`${SUP}/profiles/${encodeURIComponent(profileId)}/plans`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  getPlan: (planId: string) =>
    req<SupportPlanDetail>(`${SUP}/plans/${encodeURIComponent(planId)}`),
  savePlanItem: (
    planId: string,
    body:
      | {
          kind: PlanItemKind;
          body: string;
          measure?: string;
          owner_user_id?: string;
          target_date?: string;
          guardian_visible?: boolean;
          sort_order?: number;
          plan_summary?: string;
        }
      | { remove_id: string },
  ) =>
    req<SupportPlanDetail>(`${SUP}/plans/${encodeURIComponent(planId)}/items`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  submitPlan: (planId: string) =>
    req<SupportPlanSummary>(`${SUP}/plans/${encodeURIComponent(planId)}/submit`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  decidePlan: (planId: string, body: { approve: boolean; note?: string }) =>
    req<SupportPlanSummary>(`${SUP}/plans/${encodeURIComponent(planId)}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  archivePlan: (planId: string, body: { reason: string }) =>
    req<SupportPlanSummary>(`${SUP}/plans/${encodeURIComponent(planId)}/archive`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  addProgress: (
    planId: string,
    body: {
      item_id?: string;
      note: string;
      rating?: ProgressRating;
      guardian_visible?: boolean;
    },
  ) =>
    req<SupportProgressEntry>(`${SUP}/plans/${encodeURIComponent(planId)}/progress`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Accommodations
  listAccommodations: (profileId: string) =>
    req<AccommodationRecord[]>(`${SUP}/profiles/${encodeURIComponent(profileId)}/accommodations`),
  requestAccommodation: (
    profileId: string,
    body: {
      kind: AccommodationKind;
      category_id?: string;
      instruction: string;
      effective_from?: string;
      effective_to?: string | null;
    },
  ) =>
    req<AccommodationRecord>(`${SUP}/profiles/${encodeURIComponent(profileId)}/accommodations`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  decideAccommodation: (id: string, body: { approve: boolean; note?: string }) =>
    req<AccommodationRecord>(`${SUP}/accommodations/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  withdrawAccommodation: (id: string, body: { reason: string }) =>
    req<AccommodationRecord>(`${SUP}/accommodations/${encodeURIComponent(id)}/withdraw`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Meetings & Guardian Consent
  listMeetings: (profileId: string) =>
    req<SupportMeeting[]>(`${SUP}/profiles/${encodeURIComponent(profileId)}/meetings`),
  saveMeeting: (
    profileId: string,
    body: {
      id?: string;
      plan_id?: string;
      scheduled_at?: string;
      guardians_invited?: boolean;
      calendar_ref?: string;
      status?: "scheduled" | "held" | "cancelled";
      outcome?: string;
    },
  ) =>
    req<SupportMeeting>(`${SUP}/profiles/${encodeURIComponent(profileId)}/meetings`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  listConsents: (profileId: string) =>
    req<ConsentsPayload>(`${SUP}/profiles/${encodeURIComponent(profileId)}/consents`),
  recordConsentOnBehalf: (
    profileId: string,
    body: { guardian_id: string; purpose: ConsentPurpose; granted: boolean; note: string },
  ) =>
    req<{ purpose: ConsentPurpose; granted: boolean; occurred_at: string }>(
      `${SUP}/profiles/${encodeURIComponent(profileId)}/consents`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  guardianView: (studentId: string) =>
    req<GuardianViewPayload>(`${SUP}/students/${encodeURIComponent(studentId)}/guardian-view`),
  guardianConsent: (
    studentId: string,
    body: { purpose: ConsentPurpose; granted: boolean; note?: string },
  ) =>
    req<{ purpose: ConsentPurpose; granted: boolean; occurred_at: string }>(
      `${SUP}/students/${encodeURIComponent(studentId)}/guardian-consent`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  // Referrals & Tasks
  listReferrals: (query?: { status?: ReferralStatus; limit?: number; offset?: number }) =>
    req<SupportReferral[]>(`${SUP}/referrals`, { query }),
  createReferral: (body: {
    student_id: string;
    to_role: ReferralTargetRole;
    reason: string;
    urgency?: "routine" | "urgent";
    idempotency_key: string;
  }) => req<SupportReferral>(`${SUP}/referrals`, { method: "POST", body: JSON.stringify(body) }),
  decideReferral: (
    id: string,
    body: { accept: boolean; assign_to?: string; note?: string },
  ) =>
    req<SupportReferral>(`${SUP}/referrals/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  completeReferral: (id: string, body: { handover_note?: string }) =>
    req<SupportReferral>(`${SUP}/referrals/${encodeURIComponent(id)}/complete`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  withdrawReferral: (id: string) =>
    req<SupportReferral>(`${SUP}/referrals/${encodeURIComponent(id)}/withdraw`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  listTasks: () => req<SupportTask[]>(`${SUP}/tasks`),
  saveTask: (
    body:
      | { id: string; status: "open" | "done" | "cancelled" }
      | { referral_id: string; title: string; assigned_to: string; due_on?: string }
      | { plan_id: string; title: string; assigned_to: string; due_on?: string },
  ) => req<SupportTask>(`${SUP}/tasks`, { method: "POST", body: JSON.stringify(body) }),

  // Support Documents (M25 linked)
  listDocuments: (ref_type: SupportDocRefType, ref_id: string) =>
    req<LinkedDocument[]>(`${SUP}/documents`, { query: { ref_type, ref_id } }),
  linkDocument: (body: {
    ref_type: SupportDocRefType;
    ref_id: string;
    document_id: string;
    kind: SupportDocKind;
  }) => req<LinkedDocument>(`${SUP}/documents`, { method: "POST", body: JSON.stringify(body) }),
  unlinkDocument: (linkId: string) =>
    req<{ removed: boolean }>(`${SUP}/documents/${encodeURIComponent(linkId)}`, {
      method: "DELETE",
    }),

  // Support Reports & Audit
  report: (campus_id?: string) =>
    req<SupportReport>(`${SUP}/reports`, { query: { campus_id } }),
  audit: (query?: { student_id?: string; limit?: number; offset?: number }) =>
    req<SupportAuditRow[]>(`${SUP}/audit`, { query }),
};

export const m34SafeguardingApi = {
  // Confidential Concern Intake (open to all active school members — receipt only)
  submitConcern: (body: {
    student_id?: string;
    subject_user_id?: string;
    body?: string;
    urgency?: UrgencyLevel;
    idempotency_key: string;
  }) => req<ConcernReceipt>(`${SG}/concerns`, { method: "POST", body: JSON.stringify(body) }),

  // Restricted Case Queue & Detail
  listCases: (query?: {
    status?: CaseStatus;
    urgency?: UrgencyLevel;
    campus_id?: string;
    limit?: number;
    offset?: number;
  }) => req<SafeguardingCaseSummary[]>(`${SG}/cases`, { query }),
  getCase: (id: string) =>
    req<SafeguardingCaseDetail>(`${SG}/cases/${encodeURIComponent(id)}`),
  triageCase: (
    id: string,
    body: {
      category_id?: string;
      risk_level_id?: string;
      urgency?: UrgencyLevel;
      review_date?: string;
      reason_code?: TriageReason;
      note?: string;
      expected_version?: number;
    },
  ) =>
    req<SafeguardingCaseSummary>(`${SG}/cases/${encodeURIComponent(id)}/triage`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  assignCase: (
    id: string,
    body: { lead_user_id: string; reason_code?: AssignReason; note?: string },
  ) =>
    req<SafeguardingCaseSummary>(`${SG}/cases/${encodeURIComponent(id)}/assign`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  escalateCase: (
    id: string,
    body: {
      reason_code?: EscalateReason;
      external?: boolean;
      urgency?: "urgent" | "immediate";
      m22_referral_id?: string;
      note?: string;
    },
  ) =>
    req<SafeguardingCaseSummary>(`${SG}/cases/${encodeURIComponent(id)}/escalate`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  closeCase: (id: string, body: { reason_code: CloseReason; note: string }) =>
    req<SafeguardingCaseSummary>(`${SG}/cases/${encodeURIComponent(id)}/close`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  reopenCase: (id: string, body: { reason_code: ReopenReason; note: string }) =>
    req<SafeguardingCaseSummary>(`${SG}/cases/${encodeURIComponent(id)}/reopen`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  // Append-Only Entries, Corrections, Actions, Access, Ack, Documents
  addEntry: (id: string, body: { kind: EntryKind; source: EntrySource; body: string }) =>
    req<{ id: string; kind: EntryKind; source: EntrySource; created_at: string }>(
      `${SG}/cases/${encodeURIComponent(id)}/entries`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  correctEntry: (id: string, body: { entry_id: string; body: string }) =>
    req<{ id: string; kind: "correction"; corrects_entry_id: string; created_at: string }>(
      `${SG}/cases/${encodeURIComponent(id)}/corrections`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  saveAction: (
    id: string,
    body:
      | { id: string; status: "done" | "cancelled" }
      | { body: string; owner_user_id: string; due_on: string },
  ) =>
    req<SafeguardingAction>(`${SG}/cases/${encodeURIComponent(id)}/actions`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  grantAccess: (
    id: string,
    body: { user_id: string; role: "investigator" | "reviewer"; expires_at?: string; note?: string },
  ) =>
    req<SafeguardingCaseAccess>(`${SG}/cases/${encodeURIComponent(id)}/access`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  endAccess: (id: string, accessId: string) =>
    req<{ id: string; status: string }>(
      `${SG}/cases/${encodeURIComponent(id)}/access/${encodeURIComponent(accessId)}`,
      { method: "DELETE" },
    ),
  acknowledgeCase: (id: string) =>
    req<{ acknowledged_at: string; replayed?: boolean }>(
      `${SG}/cases/${encodeURIComponent(id)}/acknowledge`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  listCaseDocuments: (id: string) =>
    req<LinkedDocument[]>(`${SG}/cases/${encodeURIComponent(id)}/documents`),
  linkCaseDocument: (id: string, body: { document_id: string; kind: CaseDocKind }) =>
    req<{ id: string; document_id: string; kind: CaseDocKind }>(
      `${SG}/cases/${encodeURIComponent(id)}/documents`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  unlinkCaseDocument: (id: string, linkId: string) =>
    req<{ removed: boolean }>(
      `${SG}/cases/${encodeURIComponent(id)}/documents/${encodeURIComponent(linkId)}`,
      { method: "DELETE" },
    ),

  // Break-Glass (1–4 hours, single-case, read-only, reviewed by a different lead)
  requestBreakGlass: (
    caseId: string,
    body: { reason: string; hours: number; idempotency_key: string },
  ) =>
    req<{ id: string; expires_at: string; replayed?: boolean }>(
      `${SG}/cases/${encodeURIComponent(caseId)}/break-glass`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  pendingBreakGlass: () => req<PendingBreakGlass[]>(`${SG}/break-glass`),
  reviewBreakGlass: (breakGlassId: string, body: { note: string }) =>
    req<{ id: string; reviewed: boolean }>(
      `${SG}/break-glass/${encodeURIComponent(breakGlassId)}/review`,
      { method: "POST", body: JSON.stringify(body) },
    ),

  // Restricted Aggregate Reports & Audit
  report: (campus_id?: string) =>
    req<SafeguardingReport>(`${SG}/reports`, { query: { campus_id } }),
  audit: (query?: { case_id?: string; action?: string; limit?: number; offset?: number }) =>
    req<SafeguardingAuditRow[]>(`${SG}/audit`, { query }),
};

export function formatLabel(raw: string | null | undefined): string {
  if (!raw) return "—";
  return raw
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function shortId(id: string | null | undefined): string {
  if (!id) return "—";
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}
