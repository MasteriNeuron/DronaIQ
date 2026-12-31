import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 37 over the database functions. The database decides who may act: a compliance duty the school gave the person (never implied by a principal, administrator or teaching role),
 * their campus (M28), separation of duties on framework publication, evidence review, assessment approval, corrective-action verification, risk decisions and sign-off, and what each person may see.
 * This layer validates request shapes, takes the school and the person from the session, and turns a refused decision into HTTP 403. It stores nothing, contacts no regulator or accreditation body,
 * and never claims a result is an accreditation: every figure it returns is labelled as the school's own internal record.
 */
export interface CmpActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
/** A refused decision is a plain 403. */
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", "not permitted"); return r; };
const n = <T>(v: T | undefined): T | null => (v === undefined ? null : v);
const without = <T extends J>(o: T, ...keys: string[]): J => { const c: J = { ...o }; for (const k of keys) delete c[k]; return c; };

export function createComplianceService(db: Rpc) {
  const a = (x: CmpActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rd = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const ad = async (fn: string, args: Record<string, unknown>) => allowed(await rd(fn, args));

  return {
    duties: (x: CmpActor) => {  return ad("cmp_duty_list_v1", { ...a(x) }); },
    assignDuty: (x: CmpActor, b: unknown) => { const v = parse(s.dutyAssign, b); return ad("cmp_duty_assign_v1", { ...a(x), p_user_id: n(v.user_id), p_role: n(v.role), p_campus_id: n(v.campus_id), p_expires_at: n(v.expires_at), p_department: n(v.department), p_framework_id: n(v.framework_id) }); },
    myDuties: (x: CmpActor) => {  return ad("cmp_my_duties_v1", { ...a(x) }); },
    endDuty: (x: CmpActor, id: string) => {  return ad("cmp_duty_end_v1", { ...a(x), p_duty_id: id }); },
    dashboard: (x: CmpActor) => {  return ad("cmp_dashboard_v1", { ...a(x) }); },
    frameworks: (x: CmpActor) => {  return ad("cmp_frameworks_v1", { ...a(x) }); },
    createFramework: (x: CmpActor, b: unknown) => {  return ad("cmp_framework_create_v1", { ...a(x), p: parse(s.frameworkCreate, b) }); },
    framework: (x: CmpActor, id: string) => {  return ad("cmp_framework_get_v1", { ...a(x), p_framework_id: id }); },
    updateFramework: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_framework_update_v1", { ...a(x), p_framework_id: id, p: parse(s.frameworkUpdate, b) }); },
    createVersion: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_version_create_v1", { ...a(x), p_framework_id: id, p: parse(s.versionCreate, b) }); },
    version: (x: CmpActor, id: string) => {  return ad("cmp_version_get_v1", { ...a(x), p_version_id: id }); },
    updateVersion: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_version_update_v1", { ...a(x), p_version_id: id, p: parse(s.versionUpdate, b) }); },
    submitVersion: (x: CmpActor, id: string) => {  return ad("cmp_version_submit_v1", { ...a(x), p_version_id: id }); },
    publishVersion: (x: CmpActor, id: string) => {  return ad("cmp_version_publish_v1", { ...a(x), p_version_id: id }); },
    returnVersion: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_version_return_v1", { ...a(x), p_version_id: id, p_reason: n(v.reason) }); },
    retireVersion: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_version_retire_v1", { ...a(x), p_version_id: id, p_reason: n(v.reason) }); },
    addStandard: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_standard_add_v1", { ...a(x), p_version_id: id, p: parse(s.standardAdd, b) }); },
    setScoreLevels: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.scoreLevels, b); return ad("cmp_score_level_set_v1", { ...a(x), p_version_id: id, p_levels: n(v.levels) }); },
    setScopes: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.scopeSet, b); return ad("cmp_scope_set_v1", { ...a(x), p_version_id: id, p_scopes: n(v.scopes) }); },
    applicability: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.applicabilityQuery, b); return ad("cmp_applicability_v1", { ...a(x), p_version_id: id, p_campus_id: n(v.campus_id), p_programme: n(v.programme), p_institution_type: n(v.institution_type) }); },
    updateStandard: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_standard_update_v1", { ...a(x), p_standard_id: id, p: parse(s.standardUpdate, b) }); },
    removeStandard: (x: CmpActor, id: string) => {  return ad("cmp_standard_remove_v1", { ...a(x), p_standard_id: id }); },
    addStdReq: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_std_req_add_v1", { ...a(x), p_standard_id: id, p: parse(s.reqAdd, b) }); },
    removeStdReq: (x: CmpActor, id: string) => {  return ad("cmp_std_req_remove_v1", { ...a(x), p_req_id: id }); },
    adoptions: (x: CmpActor) => {  return ad("cmp_adoptions_v1", { ...a(x) }); },
    adopt: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_adopt_v1", { ...a(x), p_version_id: id, p: parse(s.adopt, b) }); },
    renewAdoption: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_adoption_renew_v1", { ...a(x), p_adoption_id: id, p: parse(s.adoptionRenew, b) }); },
    withdrawAdoption: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_adoption_withdraw_v1", { ...a(x), p_adoption_id: id, p_reason: n(v.reason) }); },
    recordExternal: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_external_record_v1", { ...a(x), p_adoption_id: id, p: parse(s.externalRecord, b) }); },
    obligations: (x: CmpActor, q: unknown) => {  return ad("cmp_obligations_v1", { ...a(x), p: parse(s.obligationsQuery, q) }); },
    createObligation: (x: CmpActor, b: unknown) => { const v = parse(s.obligationCreate, b); return ad("cmp_obligation_create_v1", { ...a(x), p: without(v, "idempotency_key"), p_idempotency_key: v.idempotency_key }); },
    obligation: (x: CmpActor, id: string) => {  return ad("cmp_obligation_get_v1", { ...a(x), p_obligation_id: id }); },
    updateObligation: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.obligationUpdate, b); return ad("cmp_obligation_update_v1", { ...a(x), p_obligation_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    obligationStatus: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.obligationStatus, b); return ad("cmp_obligation_status_v1", { ...a(x), p_obligation_id: id, p_to: n(v.to), p_note: n(v.note), p_expected_version: n(v.expected_version) }); },
    addObligationReq: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_obl_req_add_v1", { ...a(x), p_obligation_id: id, p: parse(s.oblReqAdd, b) }); },
    addSubmission: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_submission_add_v1", { ...a(x), p_obligation_id: id, p: parse(s.submissionAdd, b) }); },
    updateSubmission: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_submission_update_v1", { ...a(x), p_submission_id: id, p: parse(s.submissionUpdate, b) }); },
    signoff: (x: CmpActor, b: unknown) => { const v = parse(s.signoff, b); return ad("cmp_signoff_v1", { ...a(x), p_ref_type: n(v.ref_type), p_ref_id: n(v.ref_id), p_level: n(v.level), p_statement: n(v.statement), p_campus_id: n(v.campus_id) }); },
    evidenceList: (x: CmpActor, q: unknown) => {  return ad("cmp_evidence_list_v1", { ...a(x), p: parse(s.evidenceQuery, q) }); },
    createEvidence: (x: CmpActor, b: unknown) => { const v = parse(s.evidenceCreate, b); return ad("cmp_evidence_create_v1", { ...a(x), p: without(v, "idempotency_key"), p_idempotency_key: v.idempotency_key }); },
    evidence: (x: CmpActor, id: string) => {  return ad("cmp_evidence_get_v1", { ...a(x), p_evidence_id: id }); },
    evidenceDocument: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.documentQuery, b); return ad("cmp_evidence_document_v1", { ...a(x), p_evidence_id: id, p_version_no: n(v.version_no) }); },
    addEvidenceVersion: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.evidenceVersion, b); return ad("cmp_evidence_version_add_v1", { ...a(x), p_evidence_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    submitEvidence: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.expectedVersion, b); return ad("cmp_evidence_submit_v1", { ...a(x), p_evidence_id: id, p_expected_version: n(v.expected_version) }); },
    reviewEvidence: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.evidenceReview, b); return ad("cmp_evidence_review_v1", { ...a(x), p_evidence_id: id, p_decision: n(v.decision), p_reason: n(v.reason), p_expected_version: n(v.expected_version) }); },
    linkEvidence: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_evidence_link_v1", { ...a(x), p_evidence_id: id, p: parse(s.evidenceLink, b) }); },
    unlinkEvidence: (x: CmpActor, id: string) => {  return ad("cmp_evidence_unlink_v1", { ...a(x), p_link_id: id }); },
    reassignEvidence: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.evidenceReassign, b); return ad("cmp_evidence_reassign_v1", { ...a(x), p_evidence_id: id, p_owner_id: n(v.owner_user_id), p_reason: n(v.reason) }); },
    replaceEvidence: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.evidenceReplace, b); return ad("cmp_evidence_replace_v1", { ...a(x), p_evidence_id: id, p: without(v, "idempotency_key"), p_idempotency_key: v.idempotency_key }); },
    archiveEvidence: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_evidence_archive_v1", { ...a(x), p_evidence_id: id, p_reason: n(v.reason) }); },
    templates: (x: CmpActor) => {  return ad("cmp_templates_v1", { ...a(x) }); },
    createTemplate: (x: CmpActor, b: unknown) => {  return ad("cmp_template_create_v1", { ...a(x), p: parse(s.templateCreate, b) }); },
    retireTemplate: (x: CmpActor, id: string) => {  return ad("cmp_template_retire_v1", { ...a(x), p_template_id: id }); },
    assessments: (x: CmpActor, q: unknown) => {  return ad("cmp_assessments_v1", { ...a(x), p: parse(s.assessmentsQuery, q) }); },
    createAssessment: (x: CmpActor, b: unknown) => { const v = parse(s.assessmentCreate, b); return ad("cmp_assessment_create_v1", { ...a(x), p_template_id: v.template_id, p: without(v, "idempotency_key", "template_id"), p_idempotency_key: v.idempotency_key }); },
    assessment: (x: CmpActor, id: string) => {  return ad("cmp_assessment_get_v1", { ...a(x), p_assessment_id: id }); },
    openAssessment: (x: CmpActor, id: string) => {  return ad("cmp_assessment_open_v1", { ...a(x), p_assessment_id: id }); },
    completeAssessment: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.expectedVersion, b); return ad("cmp_assessment_complete_v1", { ...a(x), p_assessment_id: id, p_expected_version: n(v.expected_version) }); },
    cancelAssessment: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_assessment_cancel_v1", { ...a(x), p_assessment_id: id, p_reason: n(v.reason) }); },
    approveAssessment: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.approve, b); return ad("cmp_assessment_approve_v1", { ...a(x), p_assessment_id: id, p_statement: n(v.statement), p_expected_version: n(v.expected_version) }); },
    commentAssessment: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.comment, b); return ad("cmp_assessment_comment_v1", { ...a(x), p_assessment_id: id, p_body: n(v.body), p_item_id: n(v.item_id) }); },
    compareAssessments: (x: CmpActor, b: unknown) => { const v = parse(s.compareQuery, b); return ad("cmp_assessment_compare_v1", { ...a(x), p_a: n(v.a), p_b: n(v.b) }); },
    assignItem: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.itemAssign, b); return ad("cmp_item_assign_v1", { ...a(x), p_item_id: id, p_user_id: n(v.user_id), p_department: n(v.department) }); },
    respondItem: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.itemRespond, b); return ad("cmp_item_respond_v1", { ...a(x), p_item_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    reviewItem: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.itemReview, b); return ad("cmp_item_review_v1", { ...a(x), p_item_id: id, p_decision: n(v.decision), p_comment: n(v.comment), p_expected_version: n(v.expected_version) }); },
    schedules: (x: CmpActor) => {  return ad("cmp_schedules_v1", { ...a(x) }); },
    createSchedule: (x: CmpActor, b: unknown) => {  return ad("cmp_schedule_create_v1", { ...a(x), p: parse(s.scheduleCreate, b) }); },
    endSchedule: (x: CmpActor, id: string) => {  return ad("cmp_schedule_end_v1", { ...a(x), p_schedule_id: id }); },
    findings: (x: CmpActor, q: unknown) => {  return ad("cmp_findings_v1", { ...a(x), p: parse(s.findingsQuery, q) }); },
    createFinding: (x: CmpActor, b: unknown) => { const v = parse(s.findingCreate, b); return ad("cmp_finding_create_v1", { ...a(x), p: without(v, "idempotency_key"), p_idempotency_key: v.idempotency_key }); },
    finding: (x: CmpActor, id: string) => {  return ad("cmp_finding_get_v1", { ...a(x), p_finding_id: id }); },
    updateFinding: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.findingUpdate, b); return ad("cmp_finding_update_v1", { ...a(x), p_finding_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    addRootCause: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_root_cause_add_v1", { ...a(x), p_finding_id: id, p: parse(s.rootCause, b) }); },
    escalateFinding: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_finding_escalate_v1", { ...a(x), p_finding_id: id, p_reason: n(v.reason) }); },
    closeFinding: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.findingClose, b); return ad("cmp_finding_close_v1", { ...a(x), p_finding_id: id, p_note: n(v.note), p_expected_version: n(v.expected_version) }); },
    reopenFinding: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_finding_reopen_v1", { ...a(x), p_finding_id: id, p_reason: n(v.reason) }); },
    createAction: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_action_create_v1", { ...a(x), p_finding_id: id, p: parse(s.actionCreate, b) }); },
    actions: (x: CmpActor, q: unknown) => {  return ad("cmp_actions_v1", { ...a(x), p: parse(s.actionsQuery, q) }); },
    action: (x: CmpActor, id: string) => {  return ad("cmp_action_get_v1", { ...a(x), p_action_id: id }); },
    actionProgress: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.actionProgress, b); return ad("cmp_action_progress_v1", { ...a(x), p_action_id: id, p_percent: n(v.percent), p_note: n(v.note), p_expected_version: n(v.expected_version) }); },
    actionComplete: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.actionComplete, b); return ad("cmp_action_complete_v1", { ...a(x), p_action_id: id, p_note: n(v.note), p_expected_version: n(v.expected_version) }); },
    actionVerify: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.actionVerify, b); return ad("cmp_action_verify_v1", { ...a(x), p_action_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    actionExtend: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.actionExtend, b); return ad("cmp_action_extend_v1", { ...a(x), p_action_id: id, p_target_on: n(v.target_on), p_reason: n(v.reason) }); },
    actionCancel: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("cmp_action_cancel_v1", { ...a(x), p_action_id: id, p_reason: n(v.reason) }); },
    risks: (x: CmpActor, q: unknown) => {  return ad("cmp_risks_v1", { ...a(x), p: parse(s.risksQuery, q) }); },
    createRisk: (x: CmpActor, b: unknown) => { const v = parse(s.riskCreate, b); return ad("cmp_risk_create_v1", { ...a(x), p: without(v, "idempotency_key"), p_idempotency_key: v.idempotency_key }); },
    risk: (x: CmpActor, id: string) => {  return ad("cmp_risk_get_v1", { ...a(x), p_risk_id: id }); },
    updateRisk: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.riskUpdate, b); return ad("cmp_risk_update_v1", { ...a(x), p_risk_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    decideRisk: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.riskDecide, b); return ad("cmp_risk_decide_v1", { ...a(x), p_risk_id: id, p_decision: n(v.decision), p_note: n(v.note), p_expected_version: n(v.expected_version) }); },
    linkRisk: (x: CmpActor, id: string, b: unknown) => {  return ad("cmp_risk_link_v1", { ...a(x), p_risk_id: id, p: parse(s.riskLink, b) }); },
    calendar: (x: CmpActor, b: unknown) => { const v = parse(s.calendarQuery, b); return ad("cmp_calendar_v1", { ...a(x), p_from: n(v.from), p_to: n(v.to), p_campus_id: n(v.campus_id) }); },
    sources: (x: CmpActor) => {  return ad("cmp_sources_v1", { ...a(x) }); },
    sourceSummary: (x: CmpActor, id: string, b: unknown) => { const v = parse(s.sourceQuery, b); return ad("cmp_source_summary_v1", { ...a(x), p_module: id, p_campus_id: n(v.campus_id) }); },
    report: (x: CmpActor, q: unknown) => { const v = parse(s.reportQuery, q); return ad("cmp_report_v1", { ...a(x), p_kind: v.kind, p: without(v, "kind") }); },
    auditTrail: (x: CmpActor, q: unknown) => {  return ad("cmp_audit_v1", { ...a(x), p: parse(s.auditQuery, q) }); },
    sweep: () => rd("cmp_sweep_all_v1", {}),
  };
}
