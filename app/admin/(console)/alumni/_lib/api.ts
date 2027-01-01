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

export type DocumentRefType = "campaign" | "contribution" | "profile";
export type DocumentLinkKind = "campaign_doc" | "approval_record" | "acknowledgement" | "correspondence" | "profile_doc";

/** One document attached to a campaign, contribution or profile, as the server lists it. */
export interface DocumentLinkRecord {
  id: string;
  document_id: string;
  kind: DocumentLinkKind | string;
  linked_at?: string;
  disclaimer?: string | null;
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

/**
 * The server validates every request body and query strictly (lib/modules/alumni/advancement/schemas.ts): an unknown
 * field is a 400. The console forms use friendlier names, so each method below translates to the server's names.
 * tests/unit/alumni-client-contract.test.ts checks every translated request against those schemas.
 */
type Row = Record<string, unknown>;
const asRow = (v: unknown): Row => (v && typeof v === "object" ? (v as Row) : {});
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);

/** A campaign row: the server nests the money totals under `progress` and names the dates `starts_on` / `ends_on`. */
export function normalizeCampaign(raw: unknown): FundraisingCampaign {
  const r = asRow(raw);
  const progress = asRow(r.progress);
  return {
    ...(r as unknown as FundraisingCampaign),
    id: String(r.id ?? ""),
    title: String(r.title ?? ""),
    goal_paise: num(r.goal_paise) ?? 0,
    status: String(r.status ?? ""),
    received_paise: num(r.received_paise) ?? num(progress.received_paise),
    pledged_paise: num(r.pledged_paise) ?? num(progress.pledged_paise),
    reported_unverified_paise: num(r.reported_unverified_paise) ?? num(progress.reported_paise),
    starts_at: str(r.starts_at) ?? str(r.starts_on) ?? null,
    ends_at: str(r.ends_at) ?? str(r.ends_on) ?? null,
    purpose: str(r.purpose) ?? sentence(r.category) ?? null,
  };
}

/** A donor row: the server calls the name `name` and the preference `recognition`, and the totals `*_paise`. */
export function normalizeDonor(raw: unknown): DonorRecord {
  const r = asRow(raw);
  const kind = str(r.kind);
  const name = str(r.name);
  return {
    ...(r as unknown as DonorRecord),
    id: String(r.id ?? ""),
    donor_type: kind === "organisation" ? "organisation" : "individual",
    display_name: str(r.display_name) ?? (kind === "organisation" ? null : (name ?? null)),
    organisation_name: str(r.organisation_name) ?? (kind === "organisation" ? (name ?? null) : null),
    recognition_preference: (str(r.recognition_preference) ?? str(r.recognition) ?? "named") as RecognitionPreference,
    total_confirmed_paise: num(r.total_confirmed_paise) ?? num(r.received_paise),
    total_pledged_paise: num(r.total_pledged_paise) ?? num(r.pledged_paise),
  };
}

/** A pledge row: the server nests the donor and reports the whole commitment as amount x installments. */
export function normalizePledge(raw: unknown, campaign: { id: string; title?: string }): PledgeRecord {
  const r = asRow(raw);
  const donor = asRow(r.donor);
  return {
    ...(r as unknown as PledgeRecord),
    id: String(r.id ?? ""),
    campaign_id: campaign.id,
    campaign_title: campaign.title,
    donor_id: str(r.donor_id) ?? String(donor.id ?? ""),
    donor_name: str(r.donor_name) ?? str(donor.name),
    amount_paise: num(r.total_committed_paise) ?? num(r.amount_paise) ?? 0,
    status: String(r.status ?? ""),
  };
}

/** A contribution row: the server calls the state `state`, the way it was paid `method`, and nests the donor. */
export function normalizeContribution(raw: unknown, campaign: { id: string; title?: string }): ContributionRecord {
  const r = asRow(raw);
  const donor = asRow(r.donor);
  return {
    ...(r as unknown as ContributionRecord),
    id: String(r.id ?? ""),
    campaign_id: campaign.id,
    campaign_title: campaign.title,
    donor_id: str(r.donor_id) ?? String(donor.id ?? ""),
    donor_name: str(r.donor_name) ?? str(donor.name),
    channel: str(r.channel) ?? str(r.method),
    reference: String(r.reference ?? ""),
    status: str(r.status) ?? String(r.state ?? ""),
  };
}

/** A group member row: the server names the membership `member_id` and the person `profile_id`. */
export function normalizeGroupMember(raw: unknown): GroupMember {
  const r = asRow(raw);
  return { ...(r as unknown as GroupMember), id: String(r.member_id ?? r.id ?? ""), role: String(r.role ?? "member"), status: String(r.status ?? "") };
}

/** A mentoring candidate: the server identifies the person by `id`. */
export function normalizeCandidate(raw: unknown): MentoringCandidate {
  const r = asRow(raw);
  return {
    ...(r as unknown as MentoringCandidate),
    profile_id: String(r.profile_id ?? r.id ?? ""),
    full_name: String(r.full_name ?? ""),
    employer: str(r.employer) ?? str(r.organisation) ?? null,
    job_title: str(r.job_title) ?? str(r.designation) ?? null,
  };
}

/** A mentorship row in a list: the server gives the two names as `mentor` and `mentee`. */
export function normalizeMentorship(raw: unknown): MentorshipRecord {
  const r = asRow(raw);
  return {
    ...(r as unknown as MentorshipRecord),
    id: String(r.id ?? ""),
    status: String(r.status ?? ""),
    mentor_name: str(r.mentor_name) ?? str(r.mentor),
    mentee_name: str(r.mentee_name) ?? str(r.mentee),
    sessions: Array.isArray(r.sessions) ? (r.sessions as MentorshipRecord["sessions"]) : undefined,
  };
}

const sentence = (v: unknown): string | undefined => {
  const t = str(v);
  return t ? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : undefined;
};

/** A group row: the server names the type `kind` and says whether you are in it through `my_status`. */
export function normalizeGroup(raw: unknown): AlumniGroup {
  const r = asRow(raw);
  return {
    ...(r as unknown as AlumniGroup),
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    category: str(r.category) ?? str(r.kind),
    passing_year: num(r.passing_year) ?? num(r.batch_year) ?? null,
    is_member: typeof r.is_member === "boolean" ? r.is_member : r.my_status === "active",
  };
}

/** A volunteering row: the server uses `starts_on`, `capacity` and `taken`. */
export function normalizeOpportunity(raw: unknown): VolunteerOpportunity {
  const r = asRow(raw);
  return {
    ...(r as unknown as VolunteerOpportunity),
    id: String(r.id ?? ""),
    title: String(r.title ?? ""),
    status: String(r.status ?? ""),
    event_date: str(r.event_date) ?? str(r.starts_on) ?? null,
    slots: num(r.slots) ?? num(r.capacity) ?? null,
    signup_count: num(r.signup_count) ?? num(r.taken),
  };
}

/** An event row: the server reports `seats_taken` and your own RSVP under `my_rsvp`. */
export function normalizeEvent(raw: unknown): AlumniEvent {
  const r = asRow(raw);
  const mine = asRow(r.my_rsvp);
  return {
    ...(r as unknown as AlumniEvent),
    id: String(r.id ?? ""),
    title: String(r.title ?? ""),
    status: String(r.status ?? ""),
    rsvp_going_count: num(r.rsvp_going_count) ?? num(r.seats_taken),
    my_rsvp_status: str(r.my_rsvp_status) ?? str(mine.status) ?? null,
  };
}

/** A self-service request row: the text fields sit inside `payload` and the person under `profile`. */
export function normalizeRequest(raw: unknown): AlumniRequestItem {
  const r = asRow(raw);
  const payload = asRow(r.payload);
  const profile = asRow(r.profile);
  return {
    ...(r as unknown as AlumniRequestItem),
    id: String(r.id ?? ""),
    kind: String(r.kind ?? ""),
    status: String(r.status ?? ""),
    profile_id: str(r.profile_id) ?? str(profile.id),
    alumni_name: str(r.alumni_name) ?? str(profile.full_name),
    title: str(r.title) ?? str(payload.title) ?? null,
    summary: str(r.summary) ?? str(payload.summary) ?? null,
  };
}

/** An audit row: the server gives the time as `occurred_at` and the record as `ref_type` / `ref_id`. */
export function normalizeAudit(raw: unknown): AuditEntry {
  const r = asRow(raw);
  return {
    ...(r as unknown as AuditEntry),
    id: String(r.id ?? ""),
    action: String(r.action ?? ""),
    entity_type: str(r.entity_type) ?? str(r.ref_type),
    entity_id: str(r.entity_id) ?? str(r.ref_id),
    metadata: (r.metadata as Record<string, unknown> | undefined) ?? (r.meta as Record<string, unknown> | undefined),
    created_at: str(r.created_at) ?? str(r.occurred_at) ?? "",
  };
}

const slug = (v: string): string =>
  v.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 28) || "item";
const codeFor = (v: string): string => `${slug(v)}-${Math.random().toString(36).slice(2, 7)}`;

const todayIso = () => new Date().toISOString().slice(0, 10);
const drop = <T extends Record<string, unknown>>(o: T): Partial<T> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")) as Partial<T>;
const asText = (v: unknown): string | number | undefined =>
  typeof v === "number" ? v : typeof v === "string" && v.trim() ? v.trim().slice(0, 2000) : undefined;

export const alumniApi = {
  // Dashboard & Insight (4)
  getDashboard: (params?: { campus_id?: string; from?: string; to?: string }) =>
    apiRequest<AlumniDashboardData>(`/api/v1/alumni/dashboard${buildQuery(params)}`),

  getReport: (kind: ReportKind, params?: Record<string, string | number | undefined>) =>
    apiRequest<unknown>(`/api/v1/alumni/reports/${encodeURIComponent(kind)}${buildQuery(params)}`),

  getExport: (kind: ExportKind, params?: Record<string, string | number | undefined>) =>
    apiRequest<{ rows?: Record<string, unknown>[]; csv?: string; truncated?: boolean; total?: number }>(
      `/api/v1/alumni/exports/${encodeURIComponent(kind)}${buildQuery(params)}`,
    ),

  getAudit: async (params?: { action?: string; profile_id?: string; limit?: number; offset?: number }): Promise<AuditEntry[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/audit${buildQuery(params)}`), ["audit", "entries", "items", "rows"]).map(normalizeAudit),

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
    limit?: number;
    offset?: number;
  }) => {
    // "archived" is a membership state on the server, not a verification status. The server always orders by batch year, then name.
    // `sort` is not a server field (a strict schema would refuse it), so it is dropped here whoever sends it.
    const { status, sort: _sort, ...rest } = (params ?? {}) as NonNullable<typeof params> & { sort?: unknown };
    void _sort;
    const query = status === "archived" ? { ...rest, membership_status: "archived" } : { ...rest, status };
    return apiRequest<unknown>(`/api/v1/alumni/profiles${buildQuery(query)}`);
  },

  createProfile: (body: {
    full_name: string;
    passing_year: number;
    programme?: string;
    email?: string;
    phone?: string;
    confirm_not_duplicate?: boolean;
  }) =>
    apiRequest<AlumniProfileDetail>("/api/v1/alumni/profiles", {
      method: "POST",
      body: drop(body),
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

  updateProfile: (
    id: string,
    body: { expected_version?: number; city?: string; employer?: string; job_title?: string; email?: string; phone?: string },
  ) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: drop({
        expected_version: body.expected_version,
        city: body.city,
        organisation: body.employer,
        designation: body.job_title,
        email: body.email,
        phone: body.phone,
      }),
    }),

  decideProfile: (id: string, body: { decision: "verify" | "reject"; reason?: string }) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: drop({ approve: body.decision === "verify", note: body.reason }),
    }),

  linkUser: (id: string, body: { user_id: string }) =>
    apiRequest<AlumniProfileDetail>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/link-user`, {
      method: "POST",
      body,
    }),

  addAttendance: (
    id: string,
    body: { campus_id?: string | null; programme: string; from_year: number; to_year: number; class_label?: string },
  ) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/attendance`, {
      method: "POST",
      body: drop(body),
    }),

  getDuplicates: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(id)}/duplicates`),

  // Merges `id` into the target: the server keeps the profile named in the URL and folds `merge_id` into it.
  mergeProfiles: (id: string, body: { target_profile_id: string; reason: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/profiles/${encodeURIComponent(body.target_profile_id)}/merge`, {
      method: "POST",
      body: { merge_id: id, reason: body.reason },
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
  updateMe: (body: { city?: string; country?: string; organisation?: string; designation?: string; email?: string; phone?: string; willing_to_mentor?: boolean; expected_version?: number }) =>
    apiRequest<AlumniProfileDetail>("/api/v1/alumni/me", { method: "PATCH", body: drop(body) }),
  updateMyPrivacy: (body: {
    directory_consent?: boolean;
    show_graduation?: boolean;
    show_employment?: boolean;
    show_city?: boolean;
    comms_consent?: boolean;
  }) => apiRequest<unknown>("/api/v1/alumni/me/privacy", { method: "PUT", body }),
  getMyHistory: () => apiRequest<unknown>("/api/v1/alumni/me/history"),
  submitMyRequest: (body: { kind: RequestKind; title?: string; summary?: string; payload?: Record<string, unknown> }) => {
    const key = generateIdempotencyKey("request");
    const payload: Record<string, string | number> = {};
    for (const [k, v] of Object.entries({ title: body.title, summary: body.summary, ...(body.payload ?? {}) })) {
      const t = asText(v);
      if (t !== undefined) payload[k] = t;
    }
    return apiRequest<AlumniRequestItem>("/api/v1/alumni/me/requests", {
      method: "POST",
      body: { kind: body.kind, payload, idempotency_key: key },
      idempotencyKey: key,
    });
  },
  withdrawMyRequest: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/me/requests/${encodeURIComponent(id)}/withdraw`, { method: "POST", body: {} }),

  getAlumniDirectory: (params?: { q?: string; passing_year?: string; programme?: string; campus_id?: string; limit?: number; offset?: number }) =>
    apiRequest<unknown>(`/api/v1/alumni/directory${buildQuery(params)}`),

  getPublicDirectory: (params?: { tenant?: string; q?: string; passing_year?: string }) =>
    apiRequest<unknown>(`/api/alumni/directory${buildQuery(params)}`),

  getStories: (params?: { limit?: number; offset?: number }) =>
    apiRequest<unknown>(`/api/v1/alumni/stories${buildQuery(params)}`),

  // Staff Requests Queue (2)
  listRequests: async (params?: { kind?: string; status?: string; limit?: number; offset?: number }): Promise<AlumniRequestItem[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/requests${buildQuery(params)}`), ["requests", "items", "rows"]).map(normalizeRequest),
  decideRequest: (id: string, body: { decision: "approve" | "reject"; reason?: string; publish?: boolean }) =>
    apiRequest<AlumniRequestItem>(`/api/v1/alumni/requests/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: drop({ approve: body.decision === "approve", note: body.reason, publish: body.publish }),
    }),

  // Groups & Communities (5)
  listGroups: async (params?: { category?: string }): Promise<AlumniGroup[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/groups${buildQuery({ kind: params?.category })}`), ["groups", "items", "rows"]).map(normalizeGroup),
  createGroup: (body: { name: string; category: "batch" | "campus" | "programme" | "region" | "interest"; description?: string; join_policy?: "open" | "approval" }) =>
    apiRequest<AlumniGroup>("/api/v1/alumni/groups", {
      method: "POST",
      body: drop({ code: codeFor(body.name), name: body.name, kind: body.category, description: body.description, join_policy: body.join_policy }),
    }),
  joinGroup: (id: string, body?: { note?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/join`, { method: "POST", body: body ?? {} }),
  leaveGroup: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/leave`, { method: "POST", body: {} }),
  listGroupMembers: async (id: string): Promise<GroupMember[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/members`), ["members", "items", "rows"]).map(normalizeGroupMember),
  updateGroupMemberRole: (id: string, body: { profile_id: string; role: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/groups/${encodeURIComponent(id)}/members`, { method: "PUT", body }),
  decideGroupMember: (memberId: string, body: { decision: "approve" | "reject"; reason?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/group-members/${encodeURIComponent(memberId)}/decision`, {
      method: "POST",
      body: drop({ approve: body.decision === "approve", note: body.reason }),
    }),

  // Mentoring (7)
  updateMentoringSettings: (body: MentoringSettings) =>
    apiRequest<MentoringSettings>("/api/v1/alumni/mentoring/settings", {
      method: "PUT",
      body: {
        can_mentor: body.willing_to_mentor,
        seeks_mentor: body.seeking_mentor,
        topics: body.topics,
        consent_to_match: body.willing_to_mentor || body.seeking_mentor,
      },
    }),
  listMentoringCandidates: async (params?: { role?: "mentor" | "mentee"; topic?: string }): Promise<MentoringCandidate[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/mentoring/candidates${buildQuery(params)}`), ["candidates", "items", "rows"]).map(normalizeCandidate),
  listMentorships: async (params?: { status?: string }): Promise<MentorshipRecord[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/mentorships${buildQuery(params)}`), ["mentorships", "items", "rows"]).map(normalizeMentorship),
  createMentorship: (body: { mentor_profile_id: string; topic: string; note?: string }) => {
    const key = generateIdempotencyKey("mentorship");
    return apiRequest<MentorshipRecord>("/api/v1/alumni/mentorships", {
      method: "POST",
      body: drop({ target_profile_id: body.mentor_profile_id, topic: body.topic, note: body.note, idempotency_key: key }),
      idempotencyKey: key,
    });
  },
  getMentorship: (id: string) =>
    apiRequest<MentorshipRecord>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}`),
  respondMentorship: (id: string, body: { decision: "accept" | "decline"; share_contact?: boolean }) =>
    apiRequest<MentorshipRecord>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}/respond`, {
      method: "POST",
      body: drop({ accept: body.decision === "accept", share_contact: body.share_contact }),
    }),
  endMentorship: (id: string, body?: { outcome?: "achieved" | "partly" | "not_achieved" | "withdrawn" }) =>
    apiRequest<MentorshipRecord>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}/end`, {
      method: "POST",
      body: drop({ outcome: body?.outcome }),
    }),
  logMentorshipSession: (id: string, body: { session_date: string; duration_minutes: number; notes?: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/mentorships/${encodeURIComponent(id)}/sessions`, {
      method: "POST",
      body: drop({ held_on: body.session_date, minutes: body.duration_minutes, notes: body.notes }),
    }),

  // Volunteering (4)
  listOpportunities: async (params?: { status?: string }): Promise<VolunteerOpportunity[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/opportunities${buildQuery({ status: params?.status })}`), ["opportunities", "items", "rows"]).map(normalizeOpportunity),
  createOpportunity: (body: { title: string; description?: string; event_date: string; slots?: number; kind?: "volunteer" | "guest_talk" | "career_day" | "other" }) =>
    apiRequest<VolunteerOpportunity>("/api/v1/alumni/opportunities", {
      method: "POST",
      body: drop({ kind: body.kind ?? "volunteer", title: body.title, description: body.description, starts_on: body.event_date, capacity: body.slots }),
    }),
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
      body: drop({
        status: body.decision === "approve" ? "approved" : body.decision === "reject" ? "declined" : "completed",
        hours: body.hours_logged,
      }),
    }),

  // Reunions & Alumni Events (7)
  listEvents: async (params?: { status?: string }): Promise<AlumniEvent[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/events${buildQuery({ status: params?.status })}`), ["events", "items", "rows"]).map(normalizeEvent),
  createEvent: (body: { title: string; starts_at: string; venue?: string; capacity?: number; m24_event_id?: string; description?: string }) =>
    apiRequest<AlumniEvent>("/api/v1/alumni/events", { method: "POST", body: drop({ kind: "reunion", ...body }) }),
  // A proposal has no school-event link: the school's events office links it when it approves.
  proposeEvent: (body: { title: string; starts_at: string; venue?: string; capacity?: number; m24_event_id?: string; description?: string }) => {
    const { m24_event_id: _linked, ...rest } = body;
    void _linked;
    return apiRequest<AlumniEvent>("/api/v1/alumni/events/proposals", { method: "POST", body: drop({ kind: "reunion", ...rest }) });
  },
  decideEventProposal: (id: string, body: { decision: "approve" | "decline"; reason?: string }) =>
    apiRequest<AlumniEvent>(`/api/v1/alumni/events/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: drop({ approve: body.decision === "approve", note: body.reason }),
    }),
  changeEventStatus: (id: string, body: { status: string; reason?: string }) =>
    apiRequest<AlumniEvent>(`/api/v1/alumni/events/${encodeURIComponent(id)}/status`, {
      method: "POST",
      body,
    }),
  rsvpEvent: (id: string, body?: { status?: "going" | "maybe" | "declined"; guest_count?: number }) => {
    const key = generateIdempotencyKey("rsvp");
    return apiRequest<EventRsvp>(`/api/v1/alumni/events/${encodeURIComponent(id)}/rsvp`, {
      method: "POST",
      body: drop({ status: body?.status ?? "going", guest_count: body?.guest_count, idempotency_key: key }),
      idempotencyKey: key,
    });
  },
  cancelEventRsvp: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/events/${encodeURIComponent(id)}/rsvp`, { method: "DELETE" }),
  listEventRsvps: (id: string) =>
    apiRequest<unknown>(`/api/v1/alumni/events/${encodeURIComponent(id)}/rsvps`),
  markEventAttendance: (id: string, body: { profile_id: string; attended: boolean }) =>
    apiRequest<unknown>(`/api/v1/alumni/events/${encodeURIComponent(id)}/attendance`, {
      method: "POST",
      body,
    }),

  // Fundraising Campaigns, Donors, Pledges, Contributions (13)
  listCampaigns: async (params?: { status?: string; campus_id?: string }): Promise<FundraisingCampaign[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/campaigns${buildQuery({ status: params?.status })}`), ["campaigns", "items", "rows"]).map(normalizeCampaign),
  createCampaign: (body: {
    title: string;
    description?: string;
    category: "scholarship" | "infrastructure" | "library_lab" | "student_support" | "institutional" | "community";
    restriction: "restricted" | "unrestricted";
    goal_paise: number;
    starts_on: string;
    ends_on: string;
  }) =>
    apiRequest<FundraisingCampaign>("/api/v1/alumni/campaigns", {
      method: "POST",
      body: drop({ ...body, code: codeFor(body.title) }),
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
      body: drop({ approve: body.decision === "approve", note: body.reason }),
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

  listDonors: async (params?: { limit?: number; offset?: number }): Promise<DonorRecord[]> =>
    extractList<unknown>(await apiRequest<unknown>(`/api/v1/alumni/donors${buildQuery(params)}`), ["donors", "items", "rows"]).map(normalizeDonor),
  // The server keeps school-side donor records for organisations; an alumnus becomes a donor by setting their own preference.
  createDonor: (body: { organisation_name: string; display_name?: string; recognition_preference?: RecognitionPreference }) =>
    apiRequest<DonorRecord>("/api/v1/alumni/donors", {
      method: "POST",
      body: drop({ org_name: body.organisation_name, display_name: body.display_name, recognition: body.recognition_preference }),
    }),
  updateMyDonorPreference: (body: { recognition_preference: RecognitionPreference }) =>
    apiRequest<DonorRecord>("/api/v1/alumni/donors/me", { method: "PUT", body: { recognition: body.recognition_preference } }),

  // The server lists pledges for one campaign at a time.
  listPledges: (params: { campaign_id: string; status?: "pledged" | "cancelled" }) =>
    apiRequest<unknown>(`/api/v1/alumni/pledges${buildQuery(params)}`),
  createPledge: (body: {
    campaign_id: string;
    donor_id?: string;
    amount_paise: number;
    frequency?: "once" | "monthly" | "quarterly" | "yearly";
    installments?: number;
    anonymous?: boolean;
    idempotency_key?: string;
  }) => {
    const key = body.idempotency_key ?? generateIdempotencyKey("pledge");
    return apiRequest<PledgeRecord>("/api/v1/alumni/pledges", {
      method: "POST",
      body: drop({ ...body, idempotency_key: key }),
      idempotencyKey: key,
    });
  },
  cancelPledge: (id: string, body: { reason: string }) =>
    apiRequest<PledgeRecord>(`/api/v1/alumni/pledges/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body,
    }),

  /** Every pledge and contribution across the given campaigns (the server lists them one campaign at a time). */
  loadLedger: async (campaigns: ReadonlyArray<{ id: string; title?: string }>) => {
    const perCampaign = await Promise.all(
      campaigns.map(async (c) => {
        const [pledges, contributions] = await Promise.all([
          apiRequest<unknown>(`/api/v1/alumni/pledges${buildQuery({ campaign_id: c.id })}`),
          apiRequest<unknown>(`/api/v1/alumni/contributions${buildQuery({ campaign_id: c.id, limit: 500 })}`),
        ]);
        return {
          pledges: extractList<unknown>(pledges, ["pledges", "items", "rows"]).map((r) => normalizePledge(r, c)),
          contributions: extractList<unknown>(contributions, ["contributions", "items", "rows"]).map((r) => normalizeContribution(r, c)),
        };
      }),
    );
    return {
      pledges: perCampaign.flatMap((x) => x.pledges),
      contributions: perCampaign.flatMap((x) => x.contributions),
    };
  },
  // The server lists contributions for one campaign at a time.
  listContributions: (params: {
    campaign_id: string;
    state?: "reported" | "verified" | "rejected" | "reversed";
    limit?: number;
    offset?: number;
  }) => apiRequest<unknown>(`/api/v1/alumni/contributions${buildQuery(params)}`),
  recordContribution: (body: {
    campaign_id: string;
    donor_id?: string;
    pledge_id?: string | null;
    amount_paise: number;
    channel: "cash" | "bank_transfer" | "cheque" | "upi_manual" | "other";
    reference: string;
    received_on?: string;
    anonymous?: boolean;
    idempotency_key?: string;
  }) => {
    const key = body.idempotency_key ?? generateIdempotencyKey("contrib");
    const { channel, ...rest } = body;
    return apiRequest<ContributionRecord>("/api/v1/alumni/contributions", {
      method: "POST",
      body: drop({ ...rest, pledge_id: body.pledge_id ?? undefined, method: channel, received_on: body.received_on ?? todayIso(), idempotency_key: key }),
      idempotencyKey: key,
    });
  },
  decideContribution: (id: string, body: { decision: "verify" | "reject"; reason?: string }) =>
    apiRequest<ContributionRecord>(`/api/v1/alumni/contributions/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: drop({ approve: body.decision === "verify", note: body.reason }),
    }),
  reverseContribution: (id: string, body: { reason: string }) =>
    apiRequest<ContributionRecord>(`/api/v1/alumni/contributions/${encodeURIComponent(id)}/reverse`, {
      method: "POST",
      body,
    }),

  // Documents & Announcements (3)
  listDocuments: (params: { ref_type: DocumentRefType; ref_id: string }) =>
    apiRequest<unknown>(`/api/v1/alumni/documents${buildQuery(params)}`),
  linkDocument: (body: { ref_type: DocumentRefType; ref_id: string; document_id: string; kind: DocumentLinkKind }) =>
    apiRequest<DocumentLinkRecord>("/api/v1/alumni/documents", { method: "POST", body }),
  unlinkDocument: (id: string) =>
    apiRequest<{ deleted?: boolean }>(`/api/v1/alumni/documents/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  queueAnnouncement: (body: {
    kind: "newsletter" | "invitation" | "reminder" | "campaign" | "acknowledgement" | "mentoring";
    title: string;
    body: string;
    audience: "all" | "group" | "batch" | "event";
    audience_id?: string | null;
    batch_year?: number | null;
  }) => {
    const key = generateIdempotencyKey("announce");
    return apiRequest<{ queued_in_app?: number; skipped_no_consent?: number; skipped_no_account?: number; skipped_unverified?: number }>(
      "/api/v1/alumni/announcements",
      { method: "POST", body: drop({ ...body, idempotency_key: key }), idempotencyKey: key },
    );
  },
};
