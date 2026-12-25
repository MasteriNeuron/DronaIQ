export type StaffCategory = "teaching" | "non_teaching" | "admin";
export type EmploymentType = "full_time" | "part_time" | "contract" | "visiting";
export type CandidateSource =
  | "direct"
  | "portal"
  | "referral"
  | "agency"
  | "campus"
  | "walk_in"
  | "talent_pool";

export type ApplicationStage =
  | "applied"
  | "screening"
  | "shortlisted"
  | "assessment"
  | "interview"
  | "offer"
  | "verification"
  | "joining"
  | "hired"
  | "rejected"
  | "withdrawn"
  | "talent_pool";

export const PIPELINE_STAGES: readonly ApplicationStage[] = [
  "applied",
  "screening",
  "shortlisted",
  "assessment",
  "interview",
  "offer",
  "verification",
  "joining",
  "hired",
];

export const STAGE_LABELS: Record<ApplicationStage, string> = {
  applied: "Applied",
  screening: "Screening",
  shortlisted: "Shortlisted",
  assessment: "Assessment",
  interview: "Interview",
  offer: "Offer",
  verification: "Verification",
  joining: "Joining",
  hired: "Hired (M13)",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  talent_pool: "Talent Pool",
};

export interface WorkforcePlanRecord {
  id: string;
  academic_year: string;
  department: string;
  designation: string;
  planned_headcount: number;
  current_headcount: number;
  budget_paise?: number | null;
  status: string;
  notes?: string | null;
  created_at?: string;
}

export interface RequisitionRecord {
  id: string;
  code?: string;
  plan_id?: string | null;
  department: string;
  designation: string;
  staff_category: StaffCategory | string;
  employment_type: EmploymentType | string;
  campus_ref?: string | null;
  headcount: number;
  filled_count?: number;
  salary_min_paise?: number | null;
  salary_max_paise?: number | null;
  justification?: string;
  target_join_date?: string | null;
  status: string;
  created_at?: string;
}

export interface JobDescriptionRecord {
  id: string;
  code: string;
  title: string;
  summary: string;
  responsibilities?: string[];
  qualifications?: string[];
  status: string;
  version?: number;
}

export interface ApplicationFormRecord {
  id: string;
  code: string;
  fields?: Array<{ key: string; label: string; type: string; required?: boolean }>;
  status: string;
  version?: number;
}

export interface PostingRecord {
  id: string;
  code?: string;
  requisition_id: string;
  jd_id: string;
  form_id: string;
  channel: "internal" | "public" | string;
  public_slug?: string | null;
  vacancies: number;
  opens_at: string;
  closes_at: string;
  status: string;
}

export interface ApplicationRecord {
  id: string;
  application_id?: string;
  code?: string;
  application_code?: string;
  posting_id: string;
  requisition_id?: string;
  candidate_id: string;
  candidate_code?: string;
  qualification?: string | null;
  experience_years?: number | null;
  source?: string | null;
  stage: ApplicationStage | string;
  version?: number;
  created_at?: string;
  updated_at?: string;
}

export interface InterviewRecord {
  id: string;
  application_id: string;
  template_id: string;
  mode: "in_person" | "video" | "phone" | "demo_lesson" | string;
  starts_at: string;
  ends_at: string;
  location_ref?: string | null;
  status: string;
  version?: number;
}

export interface AssessmentRecord {
  id: string;
  application_id: string;
  template_id: string;
  status: string;
  due_at?: string | null;
  total_score?: number | null;
  passed?: boolean | null;
}

export interface TemplateRecord {
  id: string;
  code: string;
  kind?: string;
  status: string;
  max_score?: number;
  pass_score?: number;
  criteria?: Array<{ key: string; title: string; max: number }>;
}

export interface OfferRecord {
  id: string;
  code?: string;
  application_id: string;
  ctc_paise: number;
  designation: string;
  joining_date: string;
  valid_until?: string | null;
  status: string;
  released_at?: string | null;
  responded_at?: string | null;
  responded_via?: string | null;
  version?: number;
}

export interface VerificationCheckRecord {
  id: string;
  application_id: string;
  kind: string;
  required: boolean;
  status: string;
  summary?: string | null;
  vendor_ref?: string | null;
}

export interface JoiningItemRecord {
  id?: string;
  application_id: string;
  item_code: string;
  status: string;
  document_id?: string | null;
  note?: string | null;
}

export interface HandoffRecord {
  id: string;
  handoff_id?: string;
  application_id: string;
  idempotency_key?: string;
  status: string;
  attempts?: number;
  last_error?: string | null;
  m13_employee_ref?: string | null;
  created_at?: string;
}

export interface RecruitmentCostRecord {
  id: string;
  requisition_id: string;
  category: string;
  amount_paise: number;
  incurred_on: string;
  status?: string;
  note?: string | null;
}

export interface ExternalAdapterRecord {
  adapter_key: string;
  status: "unavailable" | "available" | "disabled" | string;
  note?: string | null;
}

export interface ApplicationEventRecord {
  id: string;
  application_id: string;
  event_type: string;
  from_stage?: string | null;
  to_stage?: string | null;
  reason?: string | null;
  created_at?: string;
}

export function formatInrFromPaise(paise: number | null | undefined): string {
  const safe = typeof paise === "number" && !Number.isNaN(paise) ? paise : 0;
  const negative = safe < 0;
  const absPaise = Math.abs(safe);
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: absPaise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(absPaise / 100);
  return negative ? `-${formatted}` : formatted;
}

export function parseRupeesToPaise(input: string | number): number | null {
  const raw = typeof input === "number" ? String(input) : input.trim().replace(/,/g, "");
  if (!raw || !/^\d+(\.\d{1,2})?$/.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  const paise = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise) || paise < 0) return null;
  return paise;
}

export function computeOfferCtcPaise(
  components: ReadonlyArray<{ code: string; annual_paise: number }>,
): number {
  return components.reduce((sum, c) => sum + (Number.isFinite(c.annual_paise) ? c.annual_paise : 0), 0);
}

export function computeConversionRate(numerator: number, denominator: number): number {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

export function computeVacancyFillRate(filled: number, totalHeadcount: number): number {
  if (totalHeadcount <= 0) return 0;
  return Math.min(100, Math.round((filled / totalHeadcount) * 1000) / 10);
}

export function generateRecIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`.replace(/[^A-Za-z0-9_.:-]/g, "").slice(0, 120);
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value == null ? "" : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildRecCsv(
  headers: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>,
): string {
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(","));
  }
  return lines.join("\r\n");
}

export function downloadCsv(filename: string, csvText: string): void {
  const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }
  if (!res.ok) {
    const errObj = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
    const msg =
      (typeof errObj.message === "string" && errObj.message) ||
      (typeof errObj.error === "string" && errObj.error) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data as T;
}

const BASE = "/api/v1/recruitment/hiring";

export const recApi = {
  // Generic read-only listings
  list: <T>(what: string, filters: Record<string, string | undefined> = {}) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v) qs.set(k, v);
    }
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<{ items: T[] }>(`${BASE}/lists/${encodeURIComponent(what)}${suffix}`);
  },

  // Settings & Adapters
  getSettings: () => apiFetch<{ config: Record<string, unknown>; version: number }>(`${BASE}/settings`),
  updateSettings: (config: Record<string, unknown>) =>
    apiFetch<Record<string, unknown>>(`${BASE}/settings`, {
      method: "PUT",
      body: JSON.stringify(config),
    }),
  setAdapter: (key: string, payload: { status: "unavailable" | "available" | "disabled"; note?: string | null }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/adapters/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  // Workforce Plans & Requisitions
  savePlan: (payload: {
    academic_year: string;
    department: string;
    designation: string;
    planned_headcount: number;
    current_headcount: number;
    budget_paise?: number | null;
    notes?: string | null;
  }) => apiFetch<Record<string, unknown>>(`${BASE}/plans`, { method: "POST", body: JSON.stringify(payload) }),
  approvePlan: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/plans/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  createRequisition: (payload: {
    plan_id?: string | null;
    department: string;
    designation: string;
    staff_category: StaffCategory;
    employment_type: EmploymentType;
    campus_ref?: string | null;
    headcount: number;
    salary_min_paise?: number | null;
    salary_max_paise?: number | null;
    justification: string;
    target_join_date?: string | null;
  }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/requisitions`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  submitRequisition: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/requisitions/${encodeURIComponent(id)}/submit`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  decideRequisition: (id: string, payload: { decision: "approve" | "reject"; note: string }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/requisitions/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  closeRequisition: (id: string, payload: { kind: "cancel" | "close"; reason: string }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/requisitions/${encodeURIComponent(id)}/close`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // JDs, Forms & Postings
  saveJobDescription: (payload: {
    code: string;
    title: string;
    summary: string;
    responsibilities: string[];
    qualifications: string[];
  }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/job-descriptions`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  approveJobDescription: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/job-descriptions/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  saveForm: (payload: {
    code: string;
    fields: Array<{
      key: string;
      label: string;
      type: "text" | "number" | "choice" | "boolean" | "document";
      required?: boolean;
      options?: string[];
    }>;
  }) => apiFetch<Record<string, unknown>>(`${BASE}/forms`, { method: "POST", body: JSON.stringify(payload) }),
  approveForm: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/forms/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  createPosting: (payload: {
    requisition_id: string;
    jd_id: string;
    form_id: string;
    channel: "internal" | "public";
    public_slug?: string | null;
    vacancies: number;
    opens_at: string;
    closes_at: string;
  }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/postings`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  publishPosting: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/postings/${encodeURIComponent(id)}/publish`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  closePosting: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/postings/${encodeURIComponent(id)}/close`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Candidates, Applications & Screening
  registerCandidate: (payload: {
    full_name: string;
    email?: string | null;
    phone?: string | null;
    qualification?: string | null;
    experience_years?: number | null;
    source: CandidateSource;
    notice_version: string;
    consent_processing: true;
    consent_talent_pool: boolean;
    consent_evidence?: string | null;
  }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/candidates`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  readCandidate: (candidateId: string, payload: { purpose: string; include_documents: boolean }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/candidates/${encodeURIComponent(candidateId)}/read`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  recordConsent: (
    candidateId: string,
    payload: {
      purpose: "processing" | "talent_pool" | "background_check" | "communication";
      granted: boolean;
      notice_version: string;
      evidence?: string | null;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/candidates/${encodeURIComponent(candidateId)}/consent`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  prepareUpload: (candidateId: string) =>
    apiFetch<{ storage_key: string; max_bytes: number; allowed_mime: string[] }>(
      `${BASE}/candidates/${encodeURIComponent(candidateId)}/prepare-upload`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  addDocument: (
    candidateId: string,
    payload: {
      application_id?: string | null;
      doc_type:
        | "resume"
        | "id_proof"
        | "address_proof"
        | "qualification_certificates"
        | "experience_letters"
        | "photo"
        | "other"
        | "reference_letter"
        | "police_clearance";
      storage_key: string;
      sha256: string;
      mime_type:
        | "application/pdf"
        | "image/jpeg"
        | "image/png"
        | "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
      size_bytes: number;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/candidates/${encodeURIComponent(candidateId)}/documents`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reviewDocument: (docId: string, decision: "accepted" | "rejected") =>
    apiFetch<Record<string, unknown>>(`${BASE}/documents/${encodeURIComponent(docId)}/review`, {
      method: "POST",
      body: JSON.stringify({ decision }),
    }),
  issueCandidateToken: (
    candidateId: string,
    payload: { purpose: "document_upload" | "consent" | "status"; application_id?: string | null; ttl_hours: number },
  ) =>
    apiFetch<{ token: string; expires_in_hours: number }>(
      `${BASE}/candidates/${encodeURIComponent(candidateId)}/tokens`,
      { method: "POST", body: JSON.stringify(payload) },
    ),
  addToTalentPool: (candidateId: string, payload: { application_id?: string | null; tags: string[]; note?: string | null }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/candidates/${encodeURIComponent(candidateId)}/talent-pool`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  removeFromTalentPool: (candidateId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/candidates/${encodeURIComponent(candidateId)}/talent-pool`, {
      method: "DELETE",
      body: JSON.stringify({ reason }),
    }),
  searchTalentPool: (filters: { tag?: string; min_experience?: number } = {}) => {
    const qs = new URLSearchParams();
    if (filters.tag) qs.set("tag", filters.tag);
    if (filters.min_experience != null) qs.set("min_experience", String(filters.min_experience));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<unknown>(`${BASE}/talent-pool${suffix}`);
  },
  listApplications: (filters: { posting_id?: string; stage?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (filters.posting_id) qs.set("posting_id", filters.posting_id);
    if (filters.stage) qs.set("stage", filters.stage);
    if (filters.limit) qs.set("limit", String(filters.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<ApplicationRecord[] | { items?: ApplicationRecord[] }>(`${BASE}/applications${suffix}`);
  },
  submitApplication: (payload: {
    posting_id: string;
    candidate_id: string;
    answers?: Record<string, unknown>;
    idempotency_key: string;
  }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  moveApplication: (
    applicationId: string,
    payload: {
      to_stage: "screening" | "shortlisted" | "assessment" | "interview" | "rejected" | "withdrawn" | "talent_pool";
      reason?: string;
      reason_code?: string;
      expected_version?: number;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/move`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  withdrawApplication: (applicationId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/withdraw`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  screenApplications: (payload: {
    posting_id: string;
    min_experience?: number | null;
    qualification_contains?: string | null;
    apply: boolean;
  }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/screening`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  enqueueMessage: (
    applicationId: string,
    payload: {
      template_key:
        | "application_received"
        | "interview_invited"
        | "interview_rescheduled"
        | "application_rejected"
        | "offer_released"
        | "verification_requested"
        | "joining_instructions"
        | "custom";
      idempotency_key: string;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/messages`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  // Assessments & Interviews
  saveAssessmentTemplate: (payload: {
    code: string;
    kind: "written_test" | "subject_test" | "demo_lesson" | "typing_test" | "practical" | "psychometric";
    criteria: Array<{ key: string; title: string; max: number }>;
    max_score: number;
    pass_score: number;
  }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/assessment-templates`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  approveAssessmentTemplate: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/assessment-templates/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  assignAssessment: (applicationId: string, payload: { template_id: string; due_at?: string | null }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/assessments`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  scoreAssessment: (id: string, scores: Record<string, number>) =>
    apiFetch<Record<string, unknown>>(`${BASE}/assessments/${encodeURIComponent(id)}/score`, {
      method: "POST",
      body: JSON.stringify({ scores }),
    }),
  waiveAssessment: (id: string, reason: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/assessments/${encodeURIComponent(id)}/waive`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  saveScorecardTemplate: (payload: { code: string; criteria: Array<{ key: string; title: string; max: number }> }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/scorecard-templates`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  approveScorecardTemplate: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/scorecard-templates/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  scheduleInterview: (
    applicationId: string,
    payload: {
      template_id: string;
      mode: "in_person" | "video" | "phone" | "demo_lesson";
      starts_at: string;
      ends_at: string;
      location_ref?: string | null;
      panel: Array<{ user_id: string; role: "lead" | "member" | "observer" }>;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/interviews`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  rescheduleInterview: (
    id: string,
    payload: { starts_at: string; ends_at: string; reason: string; expected_version: number },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/interviews/${encodeURIComponent(id)}/reschedule`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  cancelInterview: (id: string, payload: { kind: "cancelled" | "no_show"; reason: string }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/interviews/${encodeURIComponent(id)}/cancel`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  respondPanel: (id: string, payload: { response: "accepted" | "declined"; conflict: boolean }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/interviews/${encodeURIComponent(id)}/respond`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  panelView: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/interviews/${encodeURIComponent(id)}/panel-view`),
  submitScorecard: (
    id: string,
    payload: {
      scores: Record<string, number>;
      recommendation: "strong_yes" | "yes" | "no" | "strong_no";
      comments?: string | null;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/interviews/${encodeURIComponent(id)}/scorecard`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  completeInterview: (id: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/interviews/${encodeURIComponent(id)}/complete`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  // Offers, Verification, Joining & M13 Handoff
  createOffer: (
    applicationId: string,
    payload: {
      components: Array<{ code: string; annual_paise: number }>;
      designation: string;
      joining_date: string;
    },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/offers`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  decideOffer: (id: string, payload: { decision: "approve" | "reject"; note: string }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/offers/${encodeURIComponent(id)}/decision`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  releaseOffer: (id: string, payload: { letter_ref?: string | null; ttl_hours?: number } = {}) =>
    apiFetch<Record<string, unknown>>(`${BASE}/offers/${encodeURIComponent(id)}/release`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  recordOfferResponse: (id: string, payload: { decision: "accept" | "decline"; evidence: string }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/offers/${encodeURIComponent(id)}/response`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  withdrawOffer: (id: string, reason: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/offers/${encodeURIComponent(id)}/withdraw`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  expireOffers: () =>
    apiFetch<Record<string, unknown>>(`${BASE}/offers/expire`, { method: "POST", body: JSON.stringify({}) }),

  addVerification: (
    applicationId: string,
    payload: { kind: "identity" | "education" | "employment" | "reference" | "criminal" | "address"; required: boolean },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/verification`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  recordVerification: (
    checkId: string,
    payload: { result: "in_progress" | "clear" | "adverse"; summary?: string | null; vendor_ref?: string | null },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/verification/${encodeURIComponent(checkId)}/result`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  reviewAdverse: (checkId: string, payload: { decision: "proceed" | "reject"; note: string }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/verification/${encodeURIComponent(checkId)}/adverse`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  waiveVerification: (checkId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/verification/${encodeURIComponent(checkId)}/waive`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  completeVerification: (applicationId: string) =>
    apiFetch<Record<string, unknown>>(
      `${BASE}/applications/${encodeURIComponent(applicationId)}/verification-complete`,
      { method: "POST", body: JSON.stringify({}) },
    ),
  addReference: (
    applicationId: string,
    payload: { referee_name: string; referee_contact?: string | null; relationship: string },
  ) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/references`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updateJoiningItem: (
    applicationId: string,
    itemCode: string,
    payload: { status: "received" | "verified" | "waived" | "rejected"; document_id?: string | null; note?: string | null },
  ) =>
    apiFetch<Record<string, unknown>>(
      `${BASE}/applications/${encodeURIComponent(applicationId)}/joining/${encodeURIComponent(itemCode)}`,
      { method: "PUT", body: JSON.stringify(payload) },
    ),
  markJoiningReady: (applicationId: string) =>
    apiFetch<Record<string, unknown>>(
      `${BASE}/applications/${encodeURIComponent(applicationId)}/joining-ready`,
      { method: "POST", body: JSON.stringify({}) },
    ),

  // M13 Handoff
  listHandoffs: (status?: string) => {
    const qs = status ? `?status=${encodeURIComponent(status)}` : "";
    return apiFetch<HandoffRecord[] | { items?: HandoffRecord[] }>(`${BASE}/handoffs${qs}`);
  },
  requestHandoff: (applicationId: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/applications/${encodeURIComponent(applicationId)}/handoff`, {
      method: "POST",
      body: JSON.stringify({}),
    }),
  decideHandoff: (handoffId: string, payload: { decision: "approve" | "reject"; note: string }) =>
    apiFetch<Record<string, unknown>>(`${BASE}/handoffs/${encodeURIComponent(handoffId)}/decision`, {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  requeueHandoff: (handoffId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/handoffs/${encodeURIComponent(handoffId)}/requeue`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),

  // Costs, Retention & Reports
  recordCost: (payload: {
    requisition_id: string;
    category: "advertising" | "agency_fee" | "assessment" | "background_check" | "travel" | "referral_bonus" | "other";
    amount_paise: number;
    incurred_on: string;
    note?: string | null;
  }) => apiFetch<Record<string, unknown>>(`${BASE}/costs`, { method: "POST", body: JSON.stringify(payload) }),
  voidCost: (costId: string, reason: string) =>
    apiFetch<Record<string, unknown>>(`${BASE}/costs/${encodeURIComponent(costId)}/void`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  runRetention: (dryRun: boolean) =>
    apiFetch<Record<string, unknown>>(`${BASE}/retention`, {
      method: "POST",
      body: JSON.stringify({ dry_run: dryRun }),
    }),
  getSummaryReport: () => apiFetch<Record<string, unknown>>(`${BASE}/reports/summary`),
  getVacanciesReport: () => apiFetch<unknown>(`${BASE}/reports/vacancies`),
  getFunnelReport: (requisitionId?: string) => {
    const qs = requisitionId ? `?requisition_id=${encodeURIComponent(requisitionId)}` : "";
    return apiFetch<unknown>(`${BASE}/reports/funnel${qs}`);
  },
  getTimeToHireReport: (filters: { from?: string; to?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filters.from) qs.set("from", filters.from);
    if (filters.to) qs.set("to", filters.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetch<unknown>(`${BASE}/reports/time-to-hire${suffix}`);
  },
  getSourcesReport: () => apiFetch<unknown>(`${BASE}/reports/sources`),
  getCostReport: (requisitionId?: string) => {
    const qs = requisitionId ? `?requisition_id=${encodeURIComponent(requisitionId)}` : "";
    return apiFetch<unknown>(`${BASE}/reports/cost${qs}`);
  },
};
