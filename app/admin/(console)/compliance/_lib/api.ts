export type CmpDutyRole =
  | "compliance_admin"
  | "accreditation_coordinator"
  | "campus_coordinator"
  | "evidence_owner"
  | "reviewer"
  | "internal_auditor"
  | "signatory"
  | "external_assessor"
  | "trust_admin";

export const CMP_DUTY_ROLES: CmpDutyRole[] = [
  "compliance_admin",
  "accreditation_coordinator",
  "campus_coordinator",
  "evidence_owner",
  "reviewer",
  "internal_auditor",
  "signatory",
  "external_assessor",
  "trust_admin",
];

export const CMP_CLASSIFICATIONS = [
  "policy",
  "record",
  "report",
  "certificate",
  "minutes",
  "photo",
  "data_extract",
  "other",
] as const;

export const CMP_REPORT_KINDS = [
  "readiness",
  "framework_completion",
  "criterion_coverage",
  "campus_status",
  "obligations_due",
  "evidence_gaps",
  "assessment_performance",
  "findings",
  "actions",
  "risks",
  "accountability",
  "trend",
  "external_summary",
] as const;

export type CmpReportKind = (typeof CMP_REPORT_KINDS)[number];

export const CMP_OBLIGATION_MANUAL_STATUSES = [
  "applicable",
  "not_applicable",
  "pending_evidence",
  "under_review",
  "compliant",
  "partially_compliant",
  "non_compliant",
] as const;

export const CMP_OBLIGATION_ALL_STATUSES = [
  ...CMP_OBLIGATION_MANUAL_STATUSES,
  "expired",
  "overdue",
] as const;

export interface CmpDuty {
  id: string;
  user_id: string;
  role: CmpDutyRole;
  campus_id: string | null;
  department: string | null;
  framework_id: string | null;
  status: string;
  expires_at: string | null;
  created_at?: string;
}

export interface CmpDashboard {
  basis: "internal_self_assessed";
  externally_verified: false;
  obligations: Record<string, number>;
  evidence_pending_review: number;
  evidence_expiring_30d: number;
  open_findings: Record<string, number>;
  overdue_actions: number;
  open_assessments: number;
  high_risks: number;
  my: {
    assessment_items: number;
    actions: number;
    evidence: number;
  };
  duties: CmpDuty[];
}

export interface CmpFramework {
  id: string;
  code: string;
  name: string;
  body_name?: string | null;
  kind: "accreditation" | "regulatory" | "internal";
  country?: string | null;
  description?: string | null;
  status: "active" | "archived";
  published_version?: number | null;
  latest_version?: number | null;
  created_at?: string;
  versions?: CmpVersion[];
  adoptions?: CmpAdoption[];
}

export interface CmpVersion {
  id: string;
  framework_id: string;
  version: number;
  label?: string | null;
  status: "draft" | "submitted" | "published" | "superseded" | "retired";
  effective_from?: string | null;
  effective_to?: string | null;
  scoring_mode: "none" | "points" | "weighted" | "maturity";
  pass_mark?: number | null;
  change_note?: string | null;
  created_by?: string | null;
  submitted_by?: string | null;
  published_by?: string | null;
  published_at?: string | null;
  standards?: CmpStandard[];
  score_levels?: Array<{ value: number; label: string }>;
  scopes?: Array<{ campus_id?: string | null; programme?: string | null; institution_type?: string | null }>;
}

export interface CmpStandard {
  id: string;
  version_id: string;
  parent_id?: string | null;
  level: "domain" | "standard" | "criterion" | "subcriterion";
  code: string;
  title: string;
  description?: string | null;
  mandatory: boolean;
  weight?: number | null;
  max_score?: number | null;
  sort_order?: number;
  requirements?: Array<{
    id: string;
    label: string;
    classification?: string | null;
    mandatory: boolean;
    max_age_days?: number | null;
  }>;
}

export interface CmpAdoption {
  id: string;
  framework_id: string;
  version_id: string;
  campus_id?: string | null;
  adopted_on: string;
  valid_until?: string | null;
  reminder_days?: number;
  status: "adopted" | "renewal_due" | "lapsed" | "withdrawn";
  external_outcome?: string | null;
  external_ref?: string | null;
  external_note?: string | null;
  external_recorded_at?: string | null;
  framework_name?: string;
  framework_code?: string;
}

export interface CmpObligation {
  id: string;
  code: string;
  title: string;
  category: string;
  description?: string | null;
  authority?: string | null;
  level: "school" | "trust" | "campus";
  campus_id?: string | null;
  department?: string | null;
  owner_user_id?: string | null;
  status: string;
  effective_status?: string;
  effective_from?: string | null;
  expires_on?: string | null;
  frequency?: string | null;
  next_due_on?: string | null;
  renewal_due_on?: string | null;
  review_required?: boolean;
  version?: number;
  requirements?: Array<{ id: string; label: string; classification?: string; mandatory: boolean; max_age_days?: number | null }>;
  submissions?: Array<{
    id: string;
    milestone: string;
    due_on: string;
    status: string;
    external_ref?: string | null;
    external_on?: string | null;
    note?: string | null;
  }>;
  history?: Array<{ at?: string; created_at?: string; from_status?: string; to_status?: string; note?: string }>;
  signoffs?: Array<{ id: string; level: string; statement: string; signed_by?: string; created_at: string }>;
}

export interface CmpEvidence {
  id: string;
  evidence_no?: string;
  title: string;
  description?: string | null;
  classification?: string;
  department?: string | null;
  campus_id?: string | null;
  owner_user_id?: string | null;
  status: "draft" | "submitted" | "approved" | "rejected" | "expired" | "archived" | "replaced";
  confidential?: boolean;
  current_version?: number;
  valid_from?: string | null;
  valid_to?: string | null;
  version?: number;
  created_at?: string;
  versions?: Array<{
    version_no: number;
    source_kind: string;
    document_id?: string | null;
    source_module?: string | null;
    source_ref_type?: string | null;
    source_ref_id?: string | null;
    source_label?: string | null;
    statement?: string | null;
    provenance: string;
    valid_from?: string | null;
    valid_to?: string | null;
    created_at?: string;
  }>;
  reviews?: Array<{
    id?: string;
    version_no?: number;
    decision: string;
    reason: string;
    reviewer_user_id?: string;
    created_at: string;
  }>;
  links?: Array<{
    id: string;
    standard_id?: string | null;
    obligation_id?: string | null;
    finding_id?: string | null;
    action_id?: string | null;
  }>;
}

export interface CmpTemplate {
  id: string;
  name: string;
  kind: "self_assessment" | "internal_review" | "external_preparation";
  version_id: string;
  levels?: string[];
  mandatory_only?: boolean;
  status: string;
}

export interface CmpAssessment {
  id: string;
  assessment_no?: string;
  title: string;
  framework_id?: string;
  version_id?: string;
  template_id?: string;
  kind?: string;
  campus_id?: string | null;
  department?: string | null;
  status: "draft" | "open" | "completed" | "approved" | "cancelled";
  score_pct?: number | null;
  pass?: boolean | null;
  due_on?: string | null;
  completed_at?: string | null;
  approved_at?: string | null;
  version?: number;
  basis?: "internal_self_assessed";
  accreditation_granted?: false;
  note_to_reader?: string;
  items?: CmpAssessmentItem[];
  comments?: Array<{ id: string; item_id?: string | null; body: string; author_user_id?: string; created_at: string }>;
  signoffs?: Array<{ id: string; level: string; statement: string; signed_by?: string; created_at: string }>;
}

export interface CmpAssessmentItem {
  id: string;
  standard_id: string;
  code: string;
  title: string;
  level: string;
  mandatory: boolean;
  max_score?: number | null;
  weight?: number | null;
  status: string;
  assigned_to?: string | null;
  assigned_department?: string | null;
  score?: number | null;
  comment?: string | null;
  not_applicable?: boolean;
  na_reason?: string | null;
  reviewer_comment?: string | null;
  evidence_approved_count?: number;
  version?: number;
}

export interface CmpSchedule {
  id: string;
  template_id: string;
  campus_id?: string | null;
  department?: string | null;
  frequency: string;
  next_run_on: string;
  due_after_days?: number;
  active: boolean;
}

export interface CmpFinding {
  id: string;
  finding_no?: string;
  kind: "gap" | "non_conformity" | "audit_finding" | "observation";
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  description?: string | null;
  campus_id?: string | null;
  department?: string | null;
  owner_user_id?: string | null;
  status: "open" | "in_progress" | "verification" | "closed";
  due_on?: string | null;
  escalation_level?: number;
  version?: number;
  created_at?: string;
  root_causes?: Array<{ id: string; method: string; body: string; created_at: string }>;
  actions?: CmpAction[];
  evidence?: Array<{ evidence_id: string; evidence_no?: string; status: string }>;
}

export interface CmpAction {
  id: string;
  finding_id: string;
  kind: "corrective" | "preventive";
  title: string;
  description?: string | null;
  owner_user_id: string;
  department?: string | null;
  target_on: string;
  status: "planned" | "in_progress" | "completed" | "verified" | "ineffective" | "cancelled";
  percent?: number;
  escalation_level?: number;
  effectiveness?: string | null;
  version?: number;
}

export interface CmpRisk {
  id: string;
  risk_no?: string;
  title: string;
  category: string;
  description?: string | null;
  campus_id?: string | null;
  owner_user_id: string;
  likelihood: number;
  impact: number;
  rating?: number;
  band?: string;
  residual_likelihood?: number | null;
  residual_impact?: number | null;
  residual_rating?: number | null;
  mitigation?: string | null;
  review_on?: string | null;
  status: "open" | "mitigating" | "accepted" | "closed";
  version?: number;
  versions?: Array<Record<string, unknown>>;
  links?: Array<{ id: string; finding_id?: string | null; obligation_id?: string | null }>;
}

export interface CmpCalendarEntry {
  date: string;
  kind: string;
  ref_id: string;
  title: string;
  campus_id?: string | null;
  overdue: boolean;
}

export interface CmpSourceDescriptor {
  module: string;
  kind: string;
  status: "available" | "excluded" | "no_contract";
  detail: string;
}

export interface CmpReportEnvelope {
  kind: CmpReportKind;
  generated_at?: string;
  basis: "internal_self_assessed";
  externally_verified: false;
  note_to_reader?: string;
  data?: unknown;
  rows?: unknown[];
}

export interface CmpAuditEntry {
  id?: string;
  occurred_at: string;
  action: string;
  actor_user_id?: string | null;
  campus_id?: string | null;
  ref_type?: string | null;
  ref_id?: string | null;
  meta?: Record<string, unknown> | null;
}

export interface CmpCapabilities {
  roles: CmpDutyRole[];
  hasAnyDuty: boolean;
  isComplianceAdmin: boolean;
  isExternalAssessorOnly: boolean;
  canManageFrameworks: boolean;
  canPublishVersion: boolean;
  canAdoptFramework: boolean;
  canRecordExternalOutcome: boolean;
  canWriteObligations: boolean;
  canReviewObligations: boolean;
  canWriteEvidence: boolean;
  canReviewEvidence: boolean;
  canManageAssessments: boolean;
  canApproveAssessments: boolean;
  canSignoff: boolean;
  canWriteFindings: boolean;
  canVerifyActionsOrCloseFindings: boolean;
  canWriteRisks: boolean;
  canDecideRisks: boolean;
  canViewSources: boolean;
  canViewReports: boolean;
  canExportReports: boolean;
  canViewAuditTrail: boolean;
  canViewDuties: boolean;
}

/**
 * Derive UI capabilities strictly from active M37 duties (`GET /api/v1/compliance/duties/me`).
 * Zero implicit access for principal, administrator, or teacher roles.
 */
export function deriveCmpCapabilities(duties: CmpDuty[] | null | undefined): CmpCapabilities {
  const active = (duties ?? []).filter((d) => d.status === "active" || !d.status);
  const roles = Array.from(new Set(active.map((d) => d.role)));
  const has = (...allowed: CmpDutyRole[]) => allowed.some((r) => roles.includes(r));

  return {
    roles,
    hasAnyDuty: roles.length > 0,
    isComplianceAdmin: has("compliance_admin"),
    isExternalAssessorOnly: roles.length > 0 && roles.every((r) => r === "external_assessor"),
    canManageFrameworks: has("compliance_admin", "accreditation_coordinator"),
    canPublishVersion: has("compliance_admin"),
    canAdoptFramework: has("compliance_admin", "accreditation_coordinator"),
    canRecordExternalOutcome: has("compliance_admin", "signatory"),
    canWriteObligations: has("compliance_admin", "accreditation_coordinator", "campus_coordinator", "trust_admin"),
    canReviewObligations: has("compliance_admin", "reviewer", "internal_auditor", "signatory"),
    canWriteEvidence: has("compliance_admin", "accreditation_coordinator", "campus_coordinator", "evidence_owner"),
    canReviewEvidence: has("compliance_admin", "accreditation_coordinator", "campus_coordinator", "reviewer", "internal_auditor"),
    canManageAssessments: has("compliance_admin", "accreditation_coordinator", "campus_coordinator"),
    canApproveAssessments: has("compliance_admin", "signatory"),
    canSignoff: has("campus_coordinator", "signatory"),
    canWriteFindings: has("compliance_admin", "accreditation_coordinator", "campus_coordinator", "reviewer", "internal_auditor"),
    canVerifyActionsOrCloseFindings: has("compliance_admin", "accreditation_coordinator", "reviewer", "internal_auditor", "signatory"),
    canWriteRisks: has("compliance_admin", "accreditation_coordinator", "campus_coordinator", "evidence_owner"),
    canDecideRisks: has("compliance_admin", "signatory"),
    canViewSources: has("compliance_admin", "accreditation_coordinator", "campus_coordinator", "evidence_owner", "internal_auditor"),
    canViewReports: has(
      "compliance_admin",
      "accreditation_coordinator",
      "campus_coordinator",
      "reviewer",
      "internal_auditor",
      "signatory",
      "trust_admin",
    ),
    canExportReports: has("compliance_admin", "accreditation_coordinator", "internal_auditor", "signatory"),
    canViewAuditTrail: has("compliance_admin", "internal_auditor"),
    canViewDuties: has("compliance_admin", "internal_auditor"),
  };
}

export class CmpApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Remove undefined / empty-string keys so strict M37 Zod schemas never reject with 422. */
export function cleanStrictPayload<T extends Record<string, unknown>>(raw: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined || v === "") continue;
    out[k] = v;
  }
  return out;
}

export function makeCmpIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().slice(0, 14)
      : `${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
  return `${prefix}-${rand}`;
}

/** Neutralize spreadsheet formula prefixes (=, +, -, @, tab, CR) before CSV export. */
export function csvSafeCell(value: unknown): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function toFormulaSafeCsv(headers: string[], rows: unknown[][]): string {
  const headerLine = headers.map(csvSafeCell).join(",");
  const bodyLines = rows.map((row) => row.map(csvSafeCell).join(","));
  return [headerLine, ...bodyLines].join("\r\n");
}

export function formatLabel(raw: string | null | undefined): string {
  if (!raw) return "—";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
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

function qs(params?: Record<string, string | number | boolean | undefined | null>): string {
  if (!params) return "";
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1/compliance${path}`, {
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
        ? "Not available for your current compliance duty, campus scope, or separation-of-duties rule."
        : res.status === 404
          ? "Record not found or outside your permitted scope."
          : rawMsg ?? `Request failed (${res.status})`;
    throw new CmpApiError(msg, res.status, typeof obj.code === "string" ? obj.code : undefined);
  }
  return data as T;
}

export const cmpApi = {
  // Duties & Dashboard
  myDuties: () => request<CmpDuty[]>("/duties/me"),
  duties: () => request<CmpDuty[]>("/duties"),
  assignDuty: (body: Record<string, unknown>) =>
    request<CmpDuty>("/duties", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  endDuty: (id: string) => request<CmpDuty>(`/duties/${id}`, { method: "DELETE" }),
  dashboard: () => request<CmpDashboard>("/dashboard"),

  // Frameworks, Versions, Standards & Adoptions
  frameworks: () => request<CmpFramework[]>("/frameworks"),
  createFramework: (body: Record<string, unknown>) =>
    request<CmpFramework>("/frameworks", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  framework: (id: string) => request<CmpFramework>(`/frameworks/${id}`),
  updateFramework: (id: string, body: Record<string, unknown>) =>
    request<CmpFramework>(`/frameworks/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  createVersion: (frameworkId: string, body: Record<string, unknown>) =>
    request<CmpVersion>(`/frameworks/${frameworkId}/versions`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  version: (versionId: string) => request<CmpVersion>(`/versions/${versionId}`),
  updateVersion: (versionId: string, body: Record<string, unknown>) =>
    request<CmpVersion>(`/versions/${versionId}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  submitVersion: (versionId: string) =>
    request<CmpVersion>(`/versions/${versionId}/submit`, { method: "POST", body: JSON.stringify({}) }),
  publishVersion: (versionId: string) =>
    request<CmpVersion>(`/versions/${versionId}/publish`, { method: "POST", body: JSON.stringify({}) }),
  returnVersion: (versionId: string, reason: string) =>
    request<CmpVersion>(`/versions/${versionId}/return`, { method: "POST", body: JSON.stringify({ reason }) }),
  retireVersion: (versionId: string, reason: string) =>
    request<CmpVersion>(`/versions/${versionId}/retire`, { method: "POST", body: JSON.stringify({ reason }) }),
  addStandard: (versionId: string, body: Record<string, unknown>) =>
    request<CmpStandard>(`/versions/${versionId}/standards`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  updateStandard: (standardId: string, body: Record<string, unknown>) =>
    request<CmpStandard>(`/standards/${standardId}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  removeStandard: (standardId: string) => request<{ ok: boolean }>(`/standards/${standardId}`, { method: "DELETE" }),
  addStdReq: (standardId: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/standards/${standardId}/requirements`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  removeStdReq: (reqId: string) => request<{ ok: boolean }>(`/requirements/${reqId}`, { method: "DELETE" }),
  setScoreLevels: (versionId: string, levels: Array<{ value: number; label: string }>) =>
    request<Record<string, unknown>>(`/versions/${versionId}/score-levels`, { method: "PUT", body: JSON.stringify({ levels }) }),
  setScopes: (versionId: string, scopes: Array<{ campus_id?: string; programme?: string; institution_type?: string }>) =>
    request<Record<string, unknown>>(`/versions/${versionId}/scopes`, { method: "PUT", body: JSON.stringify({ scopes }) }),
  applicability: (versionId: string, q?: { campus_id?: string; programme?: string; institution_type?: string }) =>
    request<Record<string, unknown>>(`/versions/${versionId}/applicability${qs(q)}`),

  adoptions: () => request<CmpAdoption[]>("/adoptions"),
  adoptVersion: (versionId: string, body: Record<string, unknown>) =>
    request<CmpAdoption>(`/versions/${versionId}/adopt`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  renewAdoption: (adoptionId: string, body: Record<string, unknown>) =>
    request<CmpAdoption>(`/adoptions/${adoptionId}/renew`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  withdrawAdoption: (adoptionId: string, reason: string) =>
    request<CmpAdoption>(`/adoptions/${adoptionId}/withdraw`, { method: "POST", body: JSON.stringify({ reason }) }),
  recordExternal: (adoptionId: string, body: Record<string, unknown>) =>
    request<CmpAdoption>(`/adoptions/${adoptionId}/external-record`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Obligations, Submissions & Sign-offs
  obligations: (q?: { status?: string; level?: string; campus_id?: string; category?: string; department?: string; due_before?: string; limit?: number }) =>
    request<CmpObligation[]>(`/obligations${qs(q)}`),
  createObligation: (body: Record<string, unknown>) =>
    request<CmpObligation>("/obligations", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  obligation: (id: string) => request<CmpObligation>(`/obligations/${id}`),
  updateObligation: (id: string, body: Record<string, unknown>) =>
    request<CmpObligation>(`/obligations/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  setObligationStatus: (id: string, body: { to: string; note?: string; expected_version?: number }) =>
    request<CmpObligation>(`/obligations/${id}/status`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  addObligationReq: (id: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/obligations/${id}/requirements`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  addSubmission: (obligationId: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/obligations/${obligationId}/submissions`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  updateSubmission: (submissionId: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/submissions/${submissionId}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  signoff: (body: { ref_type: "assessment" | "obligation"; ref_id: string; level: "campus" | "school"; statement: string; campus_id?: string }) =>
    request<Record<string, unknown>>("/signoffs", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Evidence Register
  evidenceList: (q?: { status?: string; campus_id?: string; classification?: string; department?: string; expiring_within_days?: number; limit?: number }) =>
    request<CmpEvidence[]>(`/evidence${qs(q)}`),
  createEvidence: (body: Record<string, unknown>) =>
    request<CmpEvidence>("/evidence", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  evidence: (id: string) => request<CmpEvidence>(`/evidence/${id}`),
  evidenceDocument: (id: string, version_no?: number) =>
    request<Record<string, unknown>>(`/evidence/${id}/document${qs({ version_no })}`),
  addEvidenceVersion: (id: string, body: Record<string, unknown>) =>
    request<CmpEvidence>(`/evidence/${id}/versions`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  submitEvidence: (id: string, expected_version?: number) =>
    request<CmpEvidence>(`/evidence/${id}/submit`, { method: "POST", body: JSON.stringify(cleanStrictPayload({ expected_version })) }),
  reviewEvidence: (id: string, body: { decision: "approved" | "rejected" | "returned"; reason: string; expected_version?: number }) =>
    request<CmpEvidence>(`/evidence/${id}/review`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  linkEvidence: (id: string, body: Record<string, unknown>) =>
    request<Record<string, unknown>>(`/evidence/${id}/links`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  unlinkEvidence: (linkId: string) => request<{ ok: boolean }>(`/evidence-links/${linkId}`, { method: "DELETE" }),
  reassignEvidence: (id: string, body: { owner_user_id: string; reason: string }) =>
    request<CmpEvidence>(`/evidence/${id}/reassign`, { method: "POST", body: JSON.stringify(body) }),
  replaceEvidence: (id: string, body: Record<string, unknown>) =>
    request<CmpEvidence>(`/evidence/${id}/replace`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  archiveEvidence: (id: string, reason: string) =>
    request<CmpEvidence>(`/evidence/${id}/archive`, { method: "POST", body: JSON.stringify({ reason }) }),

  // Assessments, Templates & Schedules
  templates: () => request<CmpTemplate[]>("/templates"),
  createTemplate: (body: Record<string, unknown>) =>
    request<CmpTemplate>("/templates", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  retireTemplate: (id: string) => request<CmpTemplate>(`/templates/${id}/retire`, { method: "POST", body: JSON.stringify({}) }),
  schedules: () => request<CmpSchedule[]>("/schedules"),
  createSchedule: (body: Record<string, unknown>) =>
    request<CmpSchedule>("/schedules", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  endSchedule: (id: string) => request<CmpSchedule>(`/schedules/${id}/end`, { method: "POST", body: JSON.stringify({}) }),
  assessments: (q?: { status?: string; campus_id?: string; framework_id?: string; limit?: number }) =>
    request<CmpAssessment[]>(`/assessments${qs(q)}`),
  createAssessment: (body: Record<string, unknown>) =>
    request<CmpAssessment>("/assessments", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  assessment: (id: string) => request<CmpAssessment>(`/assessments/${id}`),
  openAssessment: (id: string) => request<CmpAssessment>(`/assessments/${id}/open`, { method: "POST", body: JSON.stringify({}) }),
  completeAssessment: (id: string, expected_version?: number) =>
    request<CmpAssessment>(`/assessments/${id}/complete`, { method: "POST", body: JSON.stringify(cleanStrictPayload({ expected_version })) }),
  cancelAssessment: (id: string, reason: string) =>
    request<CmpAssessment>(`/assessments/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
  approveAssessment: (id: string, body: { statement: string; expected_version?: number }) =>
    request<CmpAssessment>(`/assessments/${id}/approve`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  commentAssessment: (id: string, body: { body: string; item_id?: string }) =>
    request<Record<string, unknown>>(`/assessments/${id}/comments`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  compareAssessments: (a: string, b: string) =>
    request<Record<string, unknown>>(`/assessments/compare${qs({ a, b })}`),
  assignItem: (itemId: string, body: { user_id: string; department?: string }) =>
    request<CmpAssessmentItem>(`/assessment-items/${itemId}/assign`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  respondItem: (itemId: string, body: Record<string, unknown>) =>
    request<CmpAssessmentItem>(`/assessment-items/${itemId}/respond`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  reviewItem: (itemId: string, body: { decision: "accept" | "return"; comment?: string; expected_version?: number }) =>
    request<CmpAssessmentItem>(`/assessment-items/${itemId}/review`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Findings & Corrective Actions
  findings: (q?: { status?: string; severity?: string; campus_id?: string; kind?: string; limit?: number }) =>
    request<CmpFinding[]>(`/findings${qs(q)}`),
  createFinding: (body: Record<string, unknown>) =>
    request<CmpFinding>("/findings", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  finding: (id: string) => request<CmpFinding>(`/findings/${id}`),
  updateFinding: (id: string, body: Record<string, unknown>) =>
    request<CmpFinding>(`/findings/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  addRootCause: (findingId: string, body: { method: string; body: string }) =>
    request<Record<string, unknown>>(`/findings/${findingId}/root-causes`, { method: "POST", body: JSON.stringify(body) }),
  escalateFinding: (findingId: string, reason: string) =>
    request<CmpFinding>(`/findings/${findingId}/escalate`, { method: "POST", body: JSON.stringify({ reason }) }),
  closeFinding: (findingId: string, body: { note: string; expected_version?: number }) =>
    request<CmpFinding>(`/findings/${findingId}/close`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  reopenFinding: (findingId: string, reason: string) =>
    request<CmpFinding>(`/findings/${findingId}/reopen`, { method: "POST", body: JSON.stringify({ reason }) }),
  createAction: (findingId: string, body: Record<string, unknown>) =>
    request<CmpAction>(`/findings/${findingId}/actions`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  actions: (q?: { status?: string; finding_id?: string; mine?: "true" | "false"; limit?: number }) =>
    request<CmpAction[]>(`/actions${qs(q)}`),
  action: (id: string) => request<CmpAction>(`/actions/${id}`),
  actionProgress: (id: string, body: { percent: number; note?: string; expected_version?: number }) =>
    request<CmpAction>(`/actions/${id}/progress`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  actionComplete: (id: string, body: { note: string; expected_version?: number }) =>
    request<CmpAction>(`/actions/${id}/complete`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  actionVerify: (id: string, body: { effectiveness: "effective" | "partially_effective" | "ineffective"; note: string; effectiveness_review_on?: string; expected_version?: number }) =>
    request<CmpAction>(`/actions/${id}/verify`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  actionExtend: (id: string, body: { target_on: string; reason: string }) =>
    request<CmpAction>(`/actions/${id}/extend`, { method: "POST", body: JSON.stringify(body) }),
  actionCancel: (id: string, reason: string) =>
    request<CmpAction>(`/actions/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),

  // Risks
  risks: (q?: { status?: string; campus_id?: string; category?: string; limit?: number }) =>
    request<CmpRisk[]>(`/risks${qs(q)}`),
  createRisk: (body: Record<string, unknown>) =>
    request<CmpRisk>("/risks", { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  risk: (id: string) => request<CmpRisk>(`/risks/${id}`),
  updateRisk: (id: string, body: Record<string, unknown>) =>
    request<CmpRisk>(`/risks/${id}`, { method: "PATCH", body: JSON.stringify(cleanStrictPayload(body)) }),
  decideRisk: (id: string, body: { decision: "accepted" | "closed"; note: string; expected_version?: number }) =>
    request<CmpRisk>(`/risks/${id}/decision`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),
  linkRisk: (id: string, body: { finding_id?: string; obligation_id?: string }) =>
    request<Record<string, unknown>>(`/risks/${id}/links`, { method: "POST", body: JSON.stringify(cleanStrictPayload(body)) }),

  // Calendar, Sources, Reports & Audit Trail
  calendar: (q: { from: string; to: string; campus_id?: string }) =>
    request<CmpCalendarEntry[]>(`/calendar${qs(q)}`),
  sources: () => request<CmpSourceDescriptor[]>("/sources"),
  sourceSummary: (moduleCode: "M3" | "M13" | "M17" | "M23" | "M36", campus_id?: string) =>
    request<Record<string, unknown>>(`/sources/${moduleCode}/summary${qs({ campus_id })}`),
  report: (q: { kind: CmpReportKind; campus_id?: string; version_id?: string; framework_id?: string; days?: number; export?: "true" | "false" }) =>
    request<CmpReportEnvelope>(`/reports${qs(q)}`),
  auditTrail: (q?: { action?: string; ref_type?: string; ref_id?: string; from?: string; to?: string; limit?: number }) =>
    request<CmpAuditEntry[]>(`/audit-trail${qs(q)}`),
};
