export class AlumniApiError extends Error {
  status: number;
  code: string;
  details: unknown;

  constructor(message: string, status: number, code = "api_error", details?: unknown) {
    super(message);
    this.name = "AlumniApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiEnvelope<T> {
  ok?: boolean;
  data?: T;
  error?: string;
  code?: string;
  message?: string;
  details?: unknown;
  duplicates?: unknown[];
}

export type StaffRole =
  | "alumni_admin"
  | "coordinator"
  | "fundraising"
  | "events"
  | "moderator"
  | "auditor";

export type RequestKind =
  | "verification"
  | "profile_change"
  | "career_update"
  | "achievement"
  | "success_story";

export type ReportKind =
  | "alumni_by_year"
  | "alumni_by_campus"
  | "alumni_by_programme"
  | "verification"
  | "groups"
  | "events"
  | "volunteering"
  | "mentoring"
  | "campaigns"
  | "campaign_performance"
  | "donor_participation"
  | "achievements";

export type ExportKind = "alumni" | "contributions" | "pledges";

export type RecognitionPreference = "named" | "class_only" | "anonymous";

export interface AlumniDashboardData {
  profiles?: {
    total?: number;
    verified?: number;
    pending?: number;
    archived?: number;
  };
  requests?: {
    open?: number;
    pending?: number;
  };
  groups?: {
    active?: number;
    total?: number;
  };
  mentoring?: {
    active_mentorships?: number;
    active_mentors?: number;
  };
  volunteering?: {
    open_opportunities?: number;
    approved_signups?: number;
    logged_hours?: number;
  };
  events?: {
    upcoming?: number;
    total_rsvps?: number;
  };
  fundraising?: {
    active_campaigns?: number;
    pledged_paise?: number;
    reported_unverified_paise?: number;
    received_paise?: number;
    verified_contributions_count?: number;
  };
  [key: string]: unknown;
}

export interface AlumniProfileSummary {
  id: string;
  full_name: string;
  passing_year?: number | null;
  programme?: string | null;
  campus_id?: string | null;
  campus_name?: string | null;
  status: string;
  version?: number;
  user_id?: string | null;
  student_id?: string | null;
  created_by?: string | null;
  city?: string | null;
  country?: string | null;
  employer?: string | null;
  job_title?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface AlumniProfileDetail extends AlumniProfileSummary {
  email?: string | null;
  phone?: string | null;
  bio?: string | null;
  linkedin_url?: string | null;
  directory_consent?: boolean;
  show_graduation?: boolean;
  show_employment?: boolean;
  show_city?: boolean;
  show_email?: boolean;
  show_phone?: boolean;
  attendance_history?: Array<{
    id?: string;
    campus_id?: string | null;
    programme?: string | null;
    from_year?: number | null;
    to_year?: number | null;
    admission_no?: string | null;
  }>;
  [key: string]: unknown;
}

export interface DirectoryEntry {
  id?: string;
  full_name?: string;
  name?: string;
  passing_year?: number | null;
  graduation_year?: number | null;
  programme?: string | null;
  campus_name?: string | null;
  city?: string | null;
  country?: string | null;
  employer?: string | null;
  job_title?: string | null;
  bio?: string | null;
  [key: string]: unknown;
}

export interface StaffAssignment {
  id: string;
  user_id: string;
  role: StaffRole;
  campus_id?: string | null;
  user_name?: string | null;
  user_email?: string | null;
  created_at?: string;
}

export interface AlumniRequestItem {
  id: string;
  profile_id?: string;
  alumni_name?: string;
  kind: RequestKind | string;
  status: string;
  title?: string | null;
  summary?: string | null;
  payload?: Record<string, unknown>;
  published?: boolean;
  submitted_by?: string | null;
  created_at?: string;
}

export interface AlumniGroup {
  id: string;
  name: string;
  category?: string;
  description?: string | null;
  campus_id?: string | null;
  passing_year?: number | null;
  programme?: string | null;
  region?: string | null;
  join_policy?: string;
  member_count?: number;
  status?: string;
  is_member?: boolean;
}

export interface GroupMember {
  id: string;
  group_id?: string;
  profile_id?: string;
  full_name?: string;
  role: string;
  status: string;
  requested_by?: string | null;
  joined_at?: string;
}

export interface MentoringSettings {
  willing_to_mentor: boolean;
  seeking_mentor: boolean;
  topics: string[];
  availability_note?: string | null;
  max_mentees?: number | null;
}

export interface MentoringCandidate {
  profile_id: string;
  full_name: string;
  passing_year?: number | null;
  programme?: string | null;
  employer?: string | null;
  job_title?: string | null;
  topics?: string[];
  availability_note?: string | null;
}

export interface MentorshipRecord {
  id: string;
  mentor_profile_id?: string;
  mentee_profile_id?: string;
  mentor_name?: string;
  mentee_name?: string;
  status: string;
  topic?: string | null;
  note?: string | null;
  mentor_contact?: { email?: string | null; phone?: string | null } | null;
  mentee_contact?: { email?: string | null; phone?: string | null } | null;
  sessions?: Array<{
    id?: string;
    session_date?: string;
    duration_minutes?: number;
    notes?: string;
  }>;
  created_at?: string;
}

export interface VolunteerOpportunity {
  id: string;
  title: string;
  description?: string | null;
  campus_id?: string | null;
  event_date?: string | null;
  slots?: number | null;
  status: string;
  signup_count?: number;
}

export interface VolunteerSignup {
  id: string;
  opportunity_id?: string;
  profile_id?: string;
  full_name?: string;
  status: string;
  hours_logged?: number | null;
  note?: string | null;
  created_at?: string;
}

export interface AlumniEvent {
  id: string;
  title: string;
  description?: string | null;
  starts_at?: string;
  ends_at?: string | null;
  venue?: string | null;
  campus_id?: string | null;
  m24_event_id?: string | null;
  capacity?: number | null;
  status: string;
  rsvp_going_count?: number;
  rsvp_waitlist_count?: number;
  my_rsvp_status?: string | null;
  proposed_by?: string | null;
}

export interface EventRsvp {
  id: string;
  event_id?: string;
  profile_id?: string;
  full_name?: string;
  status: string;
  guest_count?: number;
  attended?: boolean;
  checked_in_at?: string | null;
}

export interface FundraisingCampaign {
  id: string;
  title: string;
  description?: string | null;
  purpose?: string | null;
  goal_paise: number;
  received_paise?: number;
  pledged_paise?: number;
  reported_unverified_paise?: number;
  status: string;
  starts_at?: string | null;
  ends_at?: string | null;
  campus_id?: string | null;
  version?: number;
  created_by?: string | null;
}

export interface DonorRecord {
  id: string;
  donor_type?: "individual" | "organisation" | string;
  display_name?: string | null;
  organisation_name?: string | null;
  profile_id?: string | null;
  passing_year?: number | null;
  recognition_preference: RecognitionPreference;
  total_confirmed_paise?: number;
  total_pledged_paise?: number;
}

export interface PledgeRecord {
  id: string;
  campaign_id: string;
  campaign_title?: string;
  donor_id: string;
  donor_name?: string;
  amount_paise: number;
  status: string;
  expected_by?: string | null;
  note?: string | null;
  created_at?: string;
}

export interface ContributionRecord {
  id: string;
  campaign_id: string;
  campaign_title?: string;
  donor_id: string;
  donor_name?: string;
  pledge_id?: string | null;
  amount_paise: number;
  channel?: string;
  reference: string;
  status: string;
  recorded_by?: string | null;
  verified_by?: string | null;
  received_on?: string | null;
  note?: string | null;
  created_at?: string;
}

export interface DocumentLinkRecord {
  id: string;
  entity_type: string;
  entity_id: string;
  m25_document_id: string;
  label?: string | null;
  category?: string;
  created_at?: string;
}

export interface AuditEntry {
  id: string;
  action: string;
  entity_type?: string;
  entity_id?: string;
  actor_user_id?: string;
  actor_name?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Pure Helpers (unit-tested in tests/m33-alumni-frontend.test.ts)
// ---------------------------------------------------------------------------

export function formatPaise(paise: number | null | undefined): string {
  const safe = typeof paise === "number" && Number.isFinite(paise) ? paise : 0;
  const rupees = safe / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

export function rupeesToPaise(rupeesInput: string | number): number {
  const num = typeof rupeesInput === "number" ? rupeesInput : Number.parseFloat(rupeesInput);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function generateIdempotencyKey(prefix = "m33"): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "m33";
  const ts = Date.now().toString(36);
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
      : `${ts}${Math.floor(Date.now() % 999999).toString(36)}`;
  return `${cleanPrefix}_${ts}_${rand}`.slice(0, 96);
}

export const CONTRIBUTION_REF_REGEX = /^[A-Za-z0-9-]{4,40}$/;
export const INDIAN_PHONE_REGEX = /^\+91[6-9]\d{9}$/;

export function isValidContributionReference(ref: string): boolean {
  return CONTRIBUTION_REF_REGEX.test(ref.trim());
}

export function isValidIndianPhone(phone: string): boolean {
  return INDIAN_PHONE_REGEX.test(phone.trim());
}

export interface FundraisingSummary {
  confirmedReceivedPaise: number;
  reportedUnverifiedPaise: number;
  reversedPaise: number;
  activePledgedPaise: number;
  cancelledPledgedPaise: number;
  verifiedContributionCount: number;
  reportedContributionCount: number;
  activePledgeCount: number;
}

/**
 * Strict fundraising honesty rule:
 * - ONLY `verified` contributions count as confirmed received money.
 * - `reported` contributions are tracked separately as unverified.
 * - `pledged` pledges are commitments only, NEVER counted as received money.
 */
export function summarizeFundraisingFigures(
  pledges: ReadonlyArray<{ amount_paise: number; status: string }>,
  contributions: ReadonlyArray<{ amount_paise: number; status: string }>,
): FundraisingSummary {
  let confirmedReceivedPaise = 0;
  let reportedUnverifiedPaise = 0;
  let reversedPaise = 0;
  let verifiedContributionCount = 0;
  let reportedContributionCount = 0;

  for (const c of contributions) {
    const amt = Number.isFinite(c.amount_paise) ? c.amount_paise : 0;
    const status = (c.status ?? "").toLowerCase();
    if (status === "verified") {
      confirmedReceivedPaise += amt;
      verifiedContributionCount += 1;
    } else if (status === "reported") {
      reportedUnverifiedPaise += amt;
      reportedContributionCount += 1;
    } else if (status === "reversed") {
      reversedPaise += amt;
    }
  }

  let activePledgedPaise = 0;
  let cancelledPledgedPaise = 0;
  let activePledgeCount = 0;

  for (const p of pledges) {
    const amt = Number.isFinite(p.amount_paise) ? p.amount_paise : 0;
    const status = (p.status ?? "").toLowerCase();
    if (status === "pledged" || status === "active") {
      activePledgedPaise += amt;
      activePledgeCount += 1;
    } else if (status === "cancelled") {
      cancelledPledgedPaise += amt;
    }
  }

  return {
    confirmedReceivedPaise,
    reportedUnverifiedPaise,
    reversedPaise,
    activePledgedPaise,
    cancelledPledgedPaise,
    verifiedContributionCount,
    reportedContributionCount,
    activePledgeCount,
  };
}

export function canVerifyProfileClientHint(
  createdByUserId: string | null | undefined,
  currentUserId: string | null | undefined,
): boolean {
  if (!createdByUserId || !currentUserId) return true;
  return createdByUserId !== currentUserId;
}

export function canApproveCampaignClientHint(
  createdByUserId: string | null | undefined,
  currentUserId: string | null | undefined,
): boolean {
  if (!createdByUserId || !currentUserId) return true;
  return createdByUserId !== currentUserId;
}

export function canConfirmContributionClientHint(
  recordedByUserId: string | null | undefined,
  currentUserId: string | null | undefined,
): boolean {
  if (!recordedByUserId || !currentUserId) return true;
  return recordedByUserId !== currentUserId;
}

export function formatDonorDisplay(donor: {
  display_name?: string | null;
  organisation_name?: string | null;
  passing_year?: number | null;
  recognition_preference: RecognitionPreference | string;
}): string {
  const pref = (donor.recognition_preference ?? "named").toLowerCase();
  if (pref === "anonymous") {
    return "Anonymous Donor";
  }
  if (pref === "class_only") {
    return donor.passing_year ? `Alumnus/Alumna — Class of ${donor.passing_year}` : "Alumni Supporter (Class Only)";
  }
  return donor.organisation_name || donor.display_name || "Named Donor";
}

export function neutralizeCsvFormula(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function rowsToSafeCsv(rows: ReadonlyArray<Record<string, unknown>>): string {
  const first = rows[0];
  if (!first) return "";
  const headers = Object.keys(first);
  const lines = [headers.map((h) => neutralizeCsvFormula(h)).join(",")];
  for (const row of rows) {
    lines.push(headers.map((h) => neutralizeCsvFormula(row[h])).join(","));
  }
  return lines.join("\r\n");
}

export function mapAlumniApiError(err: unknown): string {
  if (err instanceof AlumniApiError) {
    const code = err.code.toLowerCase();
    if (code === "self_approval") {
      return "Separation of duties: you cannot approve a campaign you created. A different authorized approver must review it.";
    }
    if (code === "self_verification") {
      return "Separation of duties: you cannot verify a profile or confirm a contribution that you created or recorded.";
    }
    if (code === "self_decision") {
      return "Separation of duties: you cannot decide on a request, group join, or event proposal you submitted.";
    }
    if (code.includes("duplicate") || err.status === 409) {
      if (err.message.toLowerCase().includes("version") || code.includes("version")) {
        return "This record was updated by someone else. Refresh the page and retry your changes.";
      }
      if (err.message.toLowerCase().includes("acknow") || err.message.toLowerCase().includes("verified")) {
        return "Acknowledgement letters can only be linked to a finance-verified contribution.";
      }
      return err.message || "A possible duplicate or state conflict was detected. Review the matching records before continuing.";
    }
    if (err.status === 403) {
      return err.message || "You do not have permission for this alumni advancement action.";
    }
    if (err.status === 404) {
      return err.message || "The requested alumni record could not be found.";
    }
    return err.message || `Request failed (${err.status}).`;
  }
  if (err instanceof Error) return err.message;
  return "Unexpected network or application error.";
}

// ---------------------------------------------------------------------------
// Core Fetch Client
// ---------------------------------------------------------------------------

function buildQuery(params?: Record<string, string | number | boolean | undefined | null>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

async function apiRequest<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
    body?: unknown;
    idempotencyKey?: string;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  const res = await fetch(path, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    credentials: "same-origin",
  });

  const contentType = res.headers.get("content-type") ?? "";
  let parsed: unknown = null;
  if (contentType.includes("application/json")) {
    parsed = await res.json().catch(() => null);
  } else {
    const text = await res.text().catch(() => "");
    parsed = text ? { data: text } : null;
  }

  if (!res.ok) {
    const env = (parsed && typeof parsed === "object" ? parsed : {}) as ApiEnvelope<unknown>;
    const code = typeof env.code === "string" ? env.code : typeof env.error === "string" ? env.error : `http_${res.status}`;
    const msg =
      typeof env.message === "string"
        ? env.message
        : typeof env.error === "string"
          ? env.error
          : `Request failed with status ${res.status}`;
    throw new AlumniApiError(msg, res.status, code, env.details ?? env.duplicates ?? parsed);
  }

  if (parsed && typeof parsed === "object" && "data" in parsed && (parsed as ApiEnvelope<T>).data !== undefined) {
    return (parsed as ApiEnvelope<T>).data as T;
  }
  return parsed as T;
}

export function extractList<T>(payload: unknown, keys: string[] = ["items", "rows", "records", "data"]): T[] {
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    for (const k of keys) {
      if (Array.isArray(obj[k])) return obj[k] as T[];
    }
  }
  return [];
}

// ---------------------------------------------------------------------------
// All 63 M33 Advancement API Routes + Public Directory Preview
// ---------------------------------------------------------------------------

export const alumniApi = {
  // Dashboard & Insight (4)
  getDashboard: (params?: { campus_id?: string; passing_year?: string; from?: string; to?: string }) =>
    apiRequest<AlumniDashboardData>(`/api/v1/alumni/dashboard${buildQuery(params)}`),

  getReport: (kind: ReportKind, params?: Record<string, string | number | undefined>) =>
    apiRequest<unknown>(`/api/v1/alumni/reports/${encodeURIComponent(kind)}${buildQuery(params)}`),

  getExport: (kind: ExportKind, params?: Record<string, string | number | undefined>) =>
    apiRequest<{ rows?: Record<string, unknown>[]; csv?: string; truncated?: boolean; total?: number }>(
      `/api/v1/alumni/exports/${encodeURIComponent(kind)}${buildQuery(params)}`,
    ),

  getAudit: (params?: { entity_type?: string; action?: string; actor_user_id?: string; limit?: number; offset?: number }) =>
    apiRequest<unknown>(`/api/v1/alumni/audit${buildQuery(params)}`),

  // Staff Duties (2)
  listStaff: () => apiRequest<unknown>("/api/v1/alumni/staff"),
  assignStaff: (body: { user_id: string; role: StaffRole; campus_id?: string | null }) =>
    apiRequest<StaffAssignment>("/api/v1/alumni/staff", { method: "POST", body }),
  removeStaff: (id: string) =>
    apiRequest<{ deleted?: boolean }>(`/api/v1/alumni/staff/${encodeURIComponent(id)}`, { method: "DELETE" }),

  // Profiles & Verification (10)
  listProfiles: (params?: {
    q?: string;
    status?: string;
    passing_year?: string;
    programme?: string;
    campus_id?: string;
    sort?: string;
    limit?: number;
    offset?: number;
  }) => apiRequest<unknown>(`/api/v1/alumni/profiles${buildQuery(params)}`),

  createProfile: (body: Record<string, unknown>) =>
    apiRequest<AlumniProfileDetail>("/api/v1/alumni/profiles", {
      method: "POST",
      body,
      idempotencyKey: generateIdempotencyKey("profile"),
    }),

  convertFromStudent: (studentId: string, body?: Record<string, unknown>) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/from-student/${encodeURIComponent(studentId)}`, {
      method: "POST",
      body: body ?? {},
      idempotencyKey: generateIdempotencyKey("from_student"),
    }),

  getProfile: (id: string) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}`),

  updateProfile: (id: string, body: Record<string, unknown>) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body,
    }),

  decideProfile: (id: string, body: { decision: "verify" | "reject"; reason?: string }) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body,
    }),

  linkUser: (id: string, body: { user_id: string }) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/link-user`, {
      method: "POST",
      body,
    }),

  addAttendance: (
    id: string,
    body: { campus_id?: string | null; programme: string; from_year: number; to_year: number; admission_no?: string },
  ) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/attendance`, {
      method: "POST",
      body,
    }),

  getDuplicates: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/duplicates`),

  mergeProfiles: (id: string, body: { target_profile_id: string; reason: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/merge`, {
      method: "POST",
      body,
    }),

  archiveProfile: (id: string, body: { reason: string; redact?: boolean }) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/archive`, {
      method: "POST",
      body,
    }),

  restoreProfile: (id: string, body?: { reason?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/restore`, {
      method: "POST",
      body: body ?? {},
    }),

  // Self-Service, Privacy & Directories (7 + public directory)
  getMe: () => apiRequest<AlumniProfileDetail>("/api/v1/alumni/me"),
  updateMe: (body: Record<string, unknown>) =>
    apiRequest<AlumniProfileDetail>("/api/v1/alumni/me", { method: "PATCH", body }),
  updateMyPrivacy: (body: {
    directory_consent?: boolean;
    show_graduation?: boolean;
    show_employment?: boolean;
    show_city?: boolean;
    show_email?: boolean;
    show_phone?: boolean;
  }) => apiRequest<unknown>("/api/v1/alumni/me/privacy", { method: "PUT", body }),
  getMyHistory: () => apiRequest<unknown>("/api/v1/alumni/me/history"),
  submitMyRequest: (body: { kind: RequestKind; title?: string; summary?: string; payload?: Record<string, unknown> }) =>
    apiRequest<AlumniRequestItem>("/api/v1/alumni/me/requests", { method: "POST", body }),
  withdrawMyRequest: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/me/requests/${encodeURIComponent(id)}/withdraw`, { method: "POST", body: {} }),

  getAlumniDirectory: (params?: { q?: string; passing_year?: string; programme?: string; campus_id?: string; limit?: number; offset?: number }) =>
    apiRequest<unknown>(`/api/v1/alumni/directory${buildQuery(params)}`),

  getPublicDirectory: (params?: { tenant?: string; q?: string; passing_year?: string }) =>
    apiRequest<unknown>(`/api/alumni/directory${buildQuery(params)}`),

  getStories: (params?: { limit?: number; offset?: number }) =>
    apiRequest<unknown>(`/api/v1/alumni/stories${buildQuery(params)}`),

  // Staff Requests Queue (2)
  listRequests: (params?: { kind?: string; status?: string; limit?: number; offset?: number }) =>
    apiRequest<unknown>(`/api/v1/alumni/requests${buildQuery(params)}`),
  decideRequest: (id: string, body: { decision: "approve" | "reject"; reason?: string; publish?: boolean }) =>
    apiRequest<AlumniRequestItem>(`/api/v1/alumni/requests/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body,
    }),

  // Groups & Communities (5)
  listGroups: (params?: { category?: string; campus_id?: string; q?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/groups${buildQuery(params)}`),
  createGroup: (body: Record<string, unknown>) =>
    apiRequest<AlumniGroup>("/api/v1/alumni/groups", { method: "POST", body }),
  joinGroup: (id: string, body?: { note?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/join`, { method: "POST", body: body ?? {} }),
  leaveGroup: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/leave`, { method: "POST", body: {} }),
  listGroupMembers: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/members`),
  updateGroupMemberRole: (id: string, body: { member_id: string; role: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/members`, { method: "PUT", body }),
  decideGroupMember: (memberId: string, body: { decision: "approve" | "reject"; reason?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/group-members/${encodeURIComponent(memberId)}/decision`, {
      method: "POST",
      body,
    }),

  // Mentoring (7)
  updateMentoringSettings: (body: MentoringSettings) =>
    apiRequest<MentoringSettings>("/api/v1/alumni/mentoring/settings", { method: "PUT", body }),
  listMentoringCandidates: (params?: { q?: string; topic?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/mentoring/candidates${buildQuery(params)}`),
  listMentorships: (params?: { status?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/mentorships${buildQuery(params)}`),
  createMentorship: (body: { mentor_profile_id: string; topic: string; note?: string }) =>
    apiRequest<MentorshipRecord>("/api/v1/alumni/mentorships", { method: "POST", body }),
  getMentorship: (id: string) =>
    apiRequest<MentorshipRecord>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}`),
  respondMentorship: (id: string, body: { decision: "accept" | "decline"; reason?: string }) =>
    apiRequest<MentorshipRecord>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}/respond`, {
      method: "POST",
      body,
    }),
  endMentorship: (id: string, body?: { reason?: string }) =>
    apiRequest<MentorshipRecord>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}/end`, {
      method: "POST",
      body: body ?? {},
    }),
  logMentorshipSession: (id: string, body: { session_date: string; duration_minutes: number; notes?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}/sessions`, {
      method: "POST",
      body,
    }),

  // Volunteering (4)
  listOpportunities: (params?: { status?: string; campus_id?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/opportunities${buildQuery(params)}`),
  createOpportunity: (body: Record<string, unknown>) =>
    apiRequest<VolunteerOpportunity>("/api/v1/alumni/opportunities", { method: "POST", body }),
  signupOpportunity: (id: string, body?: { note?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/opportunities/${encodeURIComponent(id)}/signup`, {
      method: "POST",
      body: body ?? {},
    }),
  withdrawOpportunitySignup: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/opportunities/${encodeURIComponent(id)}/signup`, {
      method: "DELETE",
    }),
  listOpportunitySignups: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/opportunities/${encodeURIComponent(id)}/signups`),
  decideVolunteerSignup: (
    signupId: string,
    body: { decision: "approve" | "reject" | "complete"; hours_logged?: number; reason?: string },
  ) =>
    apiRequest<unknown>(`/api/v1/alumni/signups/${encodeURIComponent(signupId)}/decision`, {
      method: "POST",
      body,
    }),

  // Reunions & Alumni Events (7)
  listEvents: (params?: { status?: string; campus_id?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/events${buildQuery(params)}`),
  createEvent: (body: Record<string, unknown>) =>
    apiRequest<AlumniEvent>("/api/v1/alumni/events", { method: "POST", body }),
  proposeEvent: (body: Record<string, unknown>) =>
    apiRequest<AlumniEvent>("/api/v1/alumni/events/proposals", { method: "POST", body }),
  decideEventProposal: (id: string, body: { decision: "approve" | "decline"; reason?: string }) =>
    apiRequest<AlumniEvent>(`/api/v1/alumni/events/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body,
    }),
  changeEventStatus: (id: string, body: { status: string; reason?: string }) =>
    apiRequest<AlumniEvent>(`/api/v1/alumni/events/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body,
    }),
  rsvpEvent: (id: string, body?: { guest_count?: number; note?: string }) =>
    apiRequest<EventRsvp>(`/api/v1/alumni/events/${encodeURIComponent(id)}/rsvp`, {
      method: "POST",
      body: body ?? {},
    }),
  cancelEventRsvp: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/events/${encodeURIComponent(id)}/rsvp`, { method: "DELETE" }),
  listEventRsvps: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/events/${encodeURIComponent(id)}/rsvps`),
  markEventAttendance: (id: string, body: { rsvp_id: string; attended: boolean }) =>
    apiRequest<unknown>(`/api/v1/alumni/events/${encodeURIComponent(id)}/attendance`, {
      method: "POST",
      body,
    }),

  // Fundraising Campaigns, Donors, Pledges, Contributions (13)
  listCampaigns: (params?: { status?: string; campus_id?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/campaigns${buildQuery(params)}`),
  createCampaign: (body: Record<string, unknown>) =>
    apiRequest<FundraisingCampaign>("/api/v1/alumni/campaigns", {
      method: "POST",
      body,
      idempotencyKey: generateIdempotencyKey("campaign"),
    }),
  getCampaign: (id: string) =>
    apiRequest<FundraisingCampaign>(`/api/v1/alumni/campaigns/${encodeURIComponent(id)}`),
  submitCampaign: (id: string) =>
    apiRequest<FundraisingCampaign>(`/api/v1/alumni/campaigns/${encodeURIComponent(id)}/submit`, {
      method: "POST",
      body: {},
    }),
  decideCampaign: (id: string, body: { decision: "approve" | "reject"; reason?: string }) =>
    apiRequest<FundraisingCampaign>(`/api/v1/alumni/campaigns/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body,
    }),
  publishCampaign: (id: string) =>
    apiRequest<FundraisingCampaign>(`/api/v1/alumni/campaigns/${encodeURIComponent(id)}/publish`, {
      method: "POST",
      body: {},
    }),
  closeCampaign: (id: string, body: { status: "closed" | "cancelled"; reason?: string }) =>
    apiRequest<FundraisingCampaign>(`/api/v1/alumni/campaigns/${encodeURIComponent(id)}/close`, {
      method: "POST",
      body,
    }),

  listDonors: (params?: { q?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/donors${buildQuery(params)}`),
  createDonor: (body: Record<string, unknown>) =>
    apiRequest<DonorRecord>("/api/v1/alumni/donors", { method: "POST", body }),
  updateMyDonorPreference: (body: { recognition_preference: RecognitionPreference }) =>
    apiRequest<DonorRecord>("/api/v1/alumni/donors/me", { method: "PUT", body }),

  listPledges: (params?: { campaign_id?: string; donor_id?: string; status?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/pledges${buildQuery(params)}`),
  createPledge: (body: {
    campaign_id: string;
    donor_id?: string;
    amount_paise: number;
    expected_by?: string;
    note?: string;
    idempotency_key?: string;
  }) => {
    const key = body.idempotency_key ?? generateIdempotencyKey("pledge");
    return apiRequest<PledgeRecord>("/api/v1/alumni/pledges", {
      method: "POST",
      body: { ...body, idempotency_key: key },
      idempotencyKey: key,
    });
  },
  cancelPledge: (id: string, body: { reason: string }) =>
    apiRequest<PledgeRecord>(`/api/v1/alumni/pledges/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body,
    }),

  listContributions: (params?: { campaign_id?: string; donor_id?: string; status?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/contributions${buildQuery(params)}`),
  recordContribution: (body: {
    campaign_id: string;
    donor_id?: string;
    pledge_id?: string | null;
    amount_paise: number;
    channel: string;
    reference: string;
    received_on?: string;
    note?: string;
    idempotency_key?: string;
  }) => {
    const key = body.idempotency_key ?? generateIdempotencyKey("contrib");
    return apiRequest<ContributionRecord>("/api/v1/alumni/contributions", {
      method: "POST",
      body: { ...body, idempotency_key: key },
      idempotencyKey: key,
    });
  },
  decideContribution: (id: string, body: { decision: "verify" | "reject"; reason?: string }) =>
    apiRequest<ContributionRecord>(`/api/v1/alumni/contributions/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body,
    }),
  reverseContribution: (id: string, body: { reason: string }) =>
    apiRequest<ContributionRecord>(`/api/v1/alumni/contributions/${encodeURIComponent(id)}/reverse`, {
      method: "POST",
      body,
    }),

  // Documents & Announcements (3)
  listDocuments: (params?: { entity_type?: string; entity_id?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/documents${buildQuery(params)}`),
  linkDocument: (body: {
    entity_type: string;
    entity_id: string;
    m25_document_id: string;
    category: string;
    label?: string;
  }) => apiRequest<DocumentLinkRecord>("/api/v1/alumni/documents", { method: "POST", body }),
  unlinkDocument: (id: string) =>
    apiRequest<{ deleted?: boolean }>(`/api/v1/alumni/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  queueAnnouncement: (body: {
    title: string;
    body: string;
    audience: string;
    group_id?: string | null;
    campus_id?: string | null;
    passing_year?: number | null;
  }) =>
    apiRequest<{ status?: string; queued_count?: number; recipient_count?: number; note?: string }>(
      "/api/v1/alumni/announcements",
      { method: "POST", body },
    ),
};
