import { z } from "zod";

/**
 * Request shapes for the Module 37 routes. Every object is strict: an unknown field is refused. The database validates again and decides who may act.
 * Nothing here can name a school, a person or a role for the caller: those come from the session. No field carries a password, key or private student or staff record.
 */
const uuid = z.string().uuid();
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const reason = text(5, 400);
const idem = z.string().trim().min(8).max(100);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "a date as YYYY-MM-DD");
const stamp = z.string().datetime({ offset: true });
const ver = z.number().int().min(1).optional();
const code = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/, "letters, digits, dot, dash or underscore");
const limit = z.coerce.number().int().min(1).max(300).optional();
const flag = z.enum(["true", "false"]).transform((v) => v === "true");

export const DUTY_ROLES = ["compliance_admin", "accreditation_coordinator", "campus_coordinator", "evidence_owner", "reviewer", "internal_auditor", "signatory", "external_assessor", "trust_admin"] as const;
export const CLASSIFICATIONS = ["policy", "record", "report", "certificate", "minutes", "photo", "data_extract", "other"] as const;
export const dutyAssign = z.object({ user_id: uuid, role: z.enum(DUTY_ROLES), campus_id: uuid.nullish(), expires_at: stamp.nullish(), department: text(2, 80).nullish(), framework_id: uuid.nullish() }).strict();

// frameworks
export const frameworkCreate = z.object({ code, name: text(3, 150), body_name: text(1, 150).optional(), kind: z.enum(["accreditation", "regulatory", "internal"]).optional(), country: text(1, 60).optional(), description: text(1, 800).optional(),
  label: text(1, 80).optional(), effective_from: date.optional(), effective_to: date.optional(), scoring_mode: z.enum(["none", "points", "weighted", "maturity"]).optional(), pass_mark: z.number().min(0).max(100000).optional() }).strict();
export const frameworkUpdate = z.object({ name: text(3, 150).optional(), body_name: text(1, 150).nullish(), country: text(1, 60).nullish(), description: text(1, 800).nullish(), status: z.enum(["active", "archived"]).optional() }).strict();
export const versionCreate = z.object({ label: text(1, 80).optional(), effective_from: date.optional(), effective_to: date.optional(), scoring_mode: z.enum(["none", "points", "weighted", "maturity"]).optional(), pass_mark: z.number().min(0).optional(), change_note: text(1, 400).optional() }).strict();
export const versionUpdate = z.object({ label: text(1, 80).nullish(), effective_from: date.nullish(), effective_to: date.nullish(), scoring_mode: z.enum(["none", "points", "weighted", "maturity"]).optional(), pass_mark: z.number().min(0).nullish(), change_note: text(1, 400).nullish() }).strict();
export const reasonBody = z.object({ reason }).strict();
export const standardAdd = z.object({ level: z.enum(["domain", "standard", "criterion", "subcriterion"]), parent_id: uuid.optional(), code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/), title: text(2, 200), description: text(1, 1200).optional(),
  mandatory: z.boolean().optional(), weight: z.number().min(0).max(1000).optional(), max_score: z.number().positive().max(100000).optional(), sort_order: z.number().int().min(0).max(100000).optional() }).strict();
export const standardUpdate = z.object({ title: text(2, 200).optional(), description: text(1, 1200).nullish(), mandatory: z.boolean().optional(), weight: z.number().min(0).max(1000).optional(), max_score: z.number().positive().max(100000).nullish(), sort_order: z.number().int().min(0).max(100000).optional() }).strict();
export const reqAdd = z.object({ label: text(2, 200), classification: z.enum(CLASSIFICATIONS).optional(), mandatory: z.boolean().optional(), max_age_days: z.number().int().min(1).max(3650).optional() }).strict();
export const scoreLevels = z.object({ levels: z.array(z.object({ value: z.number().min(0).max(100000), label: text(1, 80) }).strict()).max(12) }).strict();
export const scopeSet = z.object({ scopes: z.array(z.object({ campus_id: uuid.optional(), programme: text(1, 80).optional(), institution_type: text(1, 80).optional() }).strict().refine((v) => Boolean(v.campus_id || v.programme || v.institution_type), { message: "name a campus, programme or institution type" })).max(40) }).strict();
export const applicabilityQuery = z.object({ campus_id: uuid.optional(), programme: text(1, 80).optional(), institution_type: text(1, 80).optional() }).strict();

// adoption
export const adopt = z.object({ campus_id: uuid.optional(), adopted_on: date.optional(), valid_until: date.optional(), reminder_days: z.number().int().min(1).max(365).optional() }).strict();
export const adoptionRenew = z.object({ version_id: uuid.optional(), valid_until: date }).strict();
export const externalRecord = z.object({ outcome: z.enum(["not_applied", "applied", "outcome_recorded"]), reference: text(3, 120).optional(), note: text(1, 400).optional() }).strict();

// obligations
const frequency = z.enum(["one_time", "monthly", "quarterly", "half_yearly", "annual", "biennial"]);
const oblReq = z.object({ label: text(2, 200), classification: z.enum(CLASSIFICATIONS).optional(), mandatory: z.boolean().optional(), max_age_days: z.number().int().min(1).max(3650).optional() }).strict();
export const obligationCreate = z.object({ code, title: text(3, 200), category: text(2, 60), description: text(1, 1200).optional(), authority: text(1, 150).optional(), level: z.enum(["school", "trust", "campus"]).optional(), campus_id: uuid.optional(),
  effective_from: date.optional(), expires_on: date.optional(), frequency: frequency.optional(), next_due_on: date.optional(), renewal_due_on: date.optional(), department: text(2, 80).optional(), owner_user_id: uuid.optional(),
  review_required: z.boolean().optional(), remind_days: z.number().int().min(1).max(365).optional(), requirements: z.array(oblReq).max(30).optional(), idempotency_key: idem }).strict()
  .refine((v) => (v.level === "campus") === Boolean(v.campus_id), { message: "a campus obligation names its campus, and no other level does", path: ["campus_id"] });
export const obligationUpdate = z.object({ title: text(3, 200).optional(), category: text(2, 60).optional(), description: text(1, 1200).nullish(), authority: text(1, 150).nullish(), effective_from: date.nullish(), expires_on: date.nullish(), frequency: frequency.optional(),
  next_due_on: date.nullish(), renewal_due_on: date.nullish(), department: text(2, 80).nullish(), owner_user_id: uuid.nullish(), review_required: z.boolean().optional(), remind_days: z.number().int().min(1).max(365).optional(), expected_version: ver }).strict();
export const obligationsQuery = z.object({ status: z.enum(["applicable", "not_applicable", "pending_evidence", "under_review", "compliant", "partially_compliant", "non_compliant", "expired", "overdue"]).optional(), level: z.enum(["school", "trust", "campus"]).optional(),
  campus_id: uuid.optional(), category: text(1, 60).optional(), department: text(1, 80).optional(), due_before: date.optional(), limit }).strict();
export const obligationStatus = z.object({ to: z.enum(["applicable", "not_applicable", "pending_evidence", "under_review", "compliant", "partially_compliant", "non_compliant"]), note: text(5, 400).optional(), expected_version: ver }).strict();
export const submissionAdd = z.object({ milestone: text(2, 120), due_on: date, note: text(1, 400).optional() }).strict();
export const submissionUpdate = z.object({ status: z.enum(["preparing", "ready_to_submit", "submitted_externally", "acknowledged_externally"]).optional(), external_ref: text(3, 120).optional(), external_on: date.optional(), note: text(1, 400).nullish(), due_on: date.optional() }).strict();
export const signoff = z.object({ ref_type: z.enum(["assessment", "obligation"]), ref_id: uuid, level: z.enum(["campus", "school"]), statement: text(5, 400), campus_id: uuid.optional() }).strict();

// evidence
const source = {
  source_kind: z.enum(["m25_document", "module_reference", "manual_statement"]), document_id: uuid.optional(), source_module: z.enum(["M17", "M23", "M36"]).optional(), source_ref_type: z.enum(["itm_asset", "fixed_asset", "vendor", "fac_location", "fac_request"]).optional(),
  source_ref_id: uuid.optional(), source_label: text(1, 150).optional(), statement: text(3, 1500).optional(), provenance: text(3, 300), valid_from: date.optional(), valid_to: date.optional(),
};
const sourceCheck = (v: { source_kind: string; document_id?: string; source_module?: string; source_ref_type?: string; source_ref_id?: string; statement?: string }) =>
  v.source_kind === "m25_document" ? Boolean(v.document_id) : v.source_kind === "module_reference" ? Boolean(v.source_module && v.source_ref_type && v.source_ref_id) : Boolean(v.statement);
const sourceMsg = { message: "the source details do not match the source kind" };
export const evidenceCreate = z.object({ title: text(3, 200), description: text(1, 1000).optional(), classification: z.enum(CLASSIFICATIONS).optional(), department: text(2, 80).optional(), owner_user_id: uuid.optional(), campus_id: uuid.optional(),
  confidential: z.boolean().optional(), remind_days: z.number().int().min(1).max(365).optional(), ...source, idempotency_key: idem }).strict().refine(sourceCheck, sourceMsg);
export const evidenceVersion = z.object({ ...source, expected_version: ver }).strict().refine(sourceCheck, sourceMsg);
export const evidenceReplace = z.object({ title: text(3, 200).optional(), description: text(1, 1000).optional(), ...source, idempotency_key: idem }).strict().refine(sourceCheck, sourceMsg);
export const evidenceQuery = z.object({ status: z.enum(["draft", "submitted", "approved", "rejected", "expired", "archived", "replaced"]).optional(), campus_id: uuid.optional(), classification: z.enum(CLASSIFICATIONS).optional(), department: text(1, 80).optional(), expiring_within_days: z.coerce.number().int().min(0).max(3650).optional(), limit }).strict();
export const expectedVersion = z.object({ expected_version: ver }).strict();
export const evidenceReview = z.object({ decision: z.enum(["approved", "rejected", "returned"]), reason, expected_version: ver }).strict();
export const evidenceLink = z.object({ standard_id: uuid.optional(), std_req_id: uuid.optional(), obligation_id: uuid.optional(), obl_req_id: uuid.optional(), finding_id: uuid.optional(), action_id: uuid.optional() }).strict()
  .refine((v) => [v.standard_id, v.obligation_id, v.finding_id, v.action_id].filter(Boolean).length === 1, { message: "link to exactly one of a standard, obligation, finding or action" });
export const evidenceReassign = z.object({ owner_user_id: uuid, reason }).strict();
export const documentQuery = z.object({ version_no: z.coerce.number().int().min(1).optional() }).strict();

// assessments
export const templateCreate = z.object({ name: text(3, 150), kind: z.enum(["self_assessment", "internal_review", "external_preparation"]), version_id: uuid, levels: z.array(z.enum(["domain", "standard", "criterion", "subcriterion"])).min(1).max(4).optional(), mandatory_only: z.boolean().optional() }).strict();
export const assessmentCreate = z.object({ template_id: uuid, title: text(3, 150), campus_id: uuid.optional(), department: text(2, 80).optional(), programme: text(1, 80).optional(), institution_type: text(1, 80).optional(), period_start: date.optional(), period_end: date.optional(), due_on: date.optional(), idempotency_key: idem }).strict();
export const assessmentsQuery = z.object({ status: z.enum(["draft", "open", "completed", "approved", "cancelled"]).optional(), campus_id: uuid.optional(), framework_id: uuid.optional(), limit }).strict();
export const approve = z.object({ statement: text(5, 400), expected_version: ver }).strict();
export const itemAssign = z.object({ user_id: uuid, department: text(2, 80).optional() }).strict();
export const itemRespond = z.object({ score: z.number().min(0).max(100000).optional(), comment: text(3, 1000).optional(), not_applicable: z.boolean().optional(), na_reason: text(5, 300).optional(), expected_version: ver }).strict();
export const itemReview = z.object({ decision: z.enum(["accept", "return"]), comment: text(5, 500).optional(), expected_version: ver }).strict();
export const comment = z.object({ body: text(2, 800), item_id: uuid.optional() }).strict();
export const compareQuery = z.object({ a: uuid, b: uuid }).strict();
export const scheduleCreate = z.object({ template_id: uuid, campus_id: uuid.optional(), department: text(2, 80).optional(), frequency: z.enum(["monthly", "quarterly", "half_yearly", "annual"]), next_run_on: date, due_after_days: z.number().int().min(1).max(365).optional() }).strict();

// findings, actions
export const findingCreate = z.object({ kind: z.enum(["gap", "non_conformity", "audit_finding", "observation"]), severity: z.enum(["low", "medium", "high", "critical"]), title: text(3, 200), description: text(1, 1500).optional(), campus_id: uuid.optional(), department: text(2, 80).optional(),
  standard_id: uuid.optional(), obligation_id: uuid.optional(), assessment_id: uuid.optional(), item_id: uuid.optional(), owner_user_id: uuid.optional(), due_on: date.optional(), idempotency_key: idem }).strict();
export const findingUpdate = z.object({ severity: z.enum(["low", "medium", "high", "critical"]).optional(), title: text(3, 200).optional(), description: text(1, 1500).nullish(), owner_user_id: uuid.nullish(), due_on: date.nullish(), status: z.enum(["in_progress"]).optional(), expected_version: ver }).strict();
export const findingsQuery = z.object({ status: z.enum(["open", "in_progress", "verification", "closed"]).optional(), severity: z.enum(["low", "medium", "high", "critical"]).optional(), campus_id: uuid.optional(), kind: z.enum(["gap", "non_conformity", "audit_finding", "observation"]).optional(), limit }).strict();
export const rootCause = z.object({ method: z.enum(["five_whys", "fishbone", "process_review", "other"]), body: text(5, 1500) }).strict();
export const findingClose = z.object({ note: text(5, 400), expected_version: ver }).strict();
export const actionCreate = z.object({ kind: z.enum(["corrective", "preventive"]), title: text(3, 200), description: text(1, 1000).optional(), owner_user_id: uuid, department: text(2, 80).optional(), target_on: date }).strict();
export const actionsQuery = z.object({ status: z.enum(["planned", "in_progress", "completed", "verified", "ineffective", "cancelled"]).optional(), finding_id: uuid.optional(), mine: flag.optional(), limit }).strict();
export const actionProgress = z.object({ percent: z.number().int().min(0).max(99), note: text(1, 500).optional(), expected_version: ver }).strict();
export const actionComplete = z.object({ note: text(5, 500), expected_version: ver }).strict();
export const actionVerify = z.object({ effectiveness: z.enum(["effective", "partially_effective", "ineffective"]), note: text(5, 400), effectiveness_review_on: date.optional(), expected_version: ver }).strict();
export const actionExtend = z.object({ target_on: date, reason }).strict();

// risks
const score = z.number().int().min(1).max(5);
export const riskCreate = z.object({ title: text(3, 200), category: text(2, 60), description: text(1, 1200).optional(), campus_id: uuid.optional(), owner_user_id: uuid, likelihood: score, impact: score, residual_likelihood: score.optional(), residual_impact: score.optional(),
  mitigation: text(1, 1200).optional(), review_on: date.optional(), idempotency_key: idem }).strict().refine((v) => (v.residual_likelihood === undefined) === (v.residual_impact === undefined), { message: "give both residual scores or neither", path: ["residual_impact"] });
export const riskUpdate = z.object({ title: text(3, 200).optional(), description: text(1, 1200).nullish(), likelihood: score.optional(), impact: score.optional(), residual_likelihood: score.nullish(), residual_impact: score.nullish(), mitigation: text(1, 1200).nullish(), review_on: date.nullish(),
  owner_user_id: uuid.optional(), status: z.enum(["open", "mitigating"]).optional(), note: text(1, 300).optional(), expected_version: ver }).strict();
export const riskDecide = z.object({ decision: z.enum(["accepted", "closed"]), note: text(5, 400), expected_version: ver }).strict();
export const riskLink = z.object({ finding_id: uuid.optional(), obligation_id: uuid.optional() }).strict().refine((v) => Boolean(v.finding_id) !== Boolean(v.obligation_id), { message: "link to a finding or an obligation, not both" });
export const risksQuery = z.object({ status: z.enum(["open", "mitigating", "accepted", "closed"]).optional(), campus_id: uuid.optional(), category: text(1, 60).optional(), limit }).strict();

// calendar, sources, reports, audit
export const calendarQuery = z.object({ from: date, to: date, campus_id: uuid.optional() }).strict();
export const REPORT_KINDS = ["readiness", "framework_completion", "criterion_coverage", "campus_status", "obligations_due", "evidence_gaps", "assessment_performance", "findings", "actions", "risks", "accountability", "trend", "external_summary"] as const;
export const reportQuery = z.object({ kind: z.enum(REPORT_KINDS), campus_id: uuid.optional(), version_id: uuid.optional(), framework_id: uuid.optional(), days: z.coerce.number().int().min(1).max(365).optional(), export: flag.optional() }).strict();
export const sourceQuery = z.object({ campus_id: uuid.optional() }).strict();
export const auditQuery = z.object({ action: text(1, 60).optional(), ref_type: text(1, 40).optional(), ref_id: uuid.optional(), from: stamp.optional(), to: stamp.optional(), limit: z.coerce.number().int().min(1).max(500).optional() }).strict();
export const oblReqAdd = oblReq;
