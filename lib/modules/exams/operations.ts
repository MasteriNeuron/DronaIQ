import { call } from "@/lib/db/rpc";
import { z } from "zod";
import { need, run, type LedgerActor, type LedgerDb } from "./ledger";

/** Module 9 operations service: attendance, incidents, malpractice, rubrics, re-evaluation, supplementary, OMR, board exports, adapters, consumers.
 *  Permissions are the first gate; the database re-checks every separation-of-duties rule and candidate identity itself. */
const uuid = z.string().uuid();
const note = z.string().trim().min(5).max(1000);
const idem = z.string().trim().min(8).max(128);
const jsonObj = z.record(z.string(), z.unknown());

export const attendanceSchema = z.object({ rows: z.array(z.object({ student_id: uuid, status: z.enum(["present", "absent", "late", "left_early", "withdrawn"]), arrival_at: z.string().datetime({ offset: true }).optional(), departure_at: z.string().datetime({ offset: true }).optional(), note: z.string().max(500).optional() })).min(1).max(500), reason: z.string().trim().min(5).max(500).optional() });
export const incidentSchema = z.object({ student_id: uuid.nullable().optional(), kind: z.enum(["medical", "disruption", "late_arrival", "paper_issue", "facility", "invigilator", "suspected_malpractice", "other"]), severity: z.enum(["low", "medium", "high", "critical"]), description: z.string().trim().min(5).max(2000) });
export const incidentUpdateSchema = z.object({ action: z.enum(["note", "review", "resolve"]), text: z.string().trim().min(5).max(2000) });
export const malpracticeOpenSchema = z.object({ session_id: uuid, student_id: uuid, allegation_kind: z.enum(["copying", "impersonation", "unauthorised_material", "communication", "disruption", "paper_leak", "other"]), summary: z.string().trim().min(5).max(2000), incident_id: uuid.nullable().optional() });
export const investigatorSchema = z.object({ investigator_user_id: uuid });
export const evidenceSchema = z.object({ kind: z.enum(["note", "statement", "artifact"]), body: z.string().trim().max(4000).optional(), artifact_ref: z.string().trim().max(300).refine((v) => !/^https?:\/\//i.test(v), "private storage key").optional() }).refine((v) => v.body || v.artifact_ref, "body or artifact_ref");
export const malpracticeDecisionSchema = z.object({ decision: z.enum(["dismissed", "warning", "marks_deduction", "paper_cancelled", "term_disqualified"]), penalty_marks: z.number().positive().max(100).nullable().optional(), reason: note });
export const appealSchema = z.object({ reason: z.string().trim().min(10).max(2000) });
export const rubricSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/), name: z.string().trim().min(1).max(120), subject_id: uuid, class_id: uuid.nullable().optional(), config: jsonObj });
export const rubricReviseSchema = z.object({ config: jsonObj });
export const rubricEvalSchema = z.object({ schedule_id: uuid, student_id: uuid, rubric_version_id: uuid, scores: z.record(z.string(), z.number()), comment: z.string().max(1000).optional(), idempotency_key: idem });
export const rubricApplySchema = z.object({ component: z.enum(["theory", "internal"]) });
export const reevalPolicySchema = z.object({ opens_at: z.string().datetime({ offset: true }), closes_at: z.string().datetime({ offset: true }), max_requests_per_student: z.number().int().min(1).max(20).default(3), allowed_kinds: z.array(z.enum(["retotal", "reevaluation", "script_verification"])).min(1).default(["retotal", "reevaluation", "script_verification"]), fee_reference_required: z.boolean().default(false) });
export const reevalRequestSchema = z.object({ schedule_id: uuid, student_id: uuid, kind: z.enum(["retotal", "reevaluation", "script_verification"]), reason: note, fee_reference: z.string().trim().max(80).optional() });
export const reevalAcceptSchema = z.object({ assignee_user_id: uuid.optional(), reject: z.boolean().default(false), note: z.string().trim().max(1000).optional() });
export const reevalEvaluateSchema = z.object({ new_theory: z.number().min(0).nullable().optional(), new_internal: z.number().min(0).nullable().optional(), reason: note });
export const reevalApplySchema = z.object({ note });
export const supplementaryPolicySchema = z.object({ source_term_id: uuid, target_term_id: uuid, kind: z.enum(["supplementary", "improvement"]), marks_policy: z.enum(["replace", "best_of", "cap_at_pass"]), max_attempts: z.number().int().min(1).max(5).default(1), opens_at: z.string().datetime({ offset: true }), closes_at: z.string().datetime({ offset: true }) });
export const supplementaryRegisterSchema = z.object({ student_id: uuid, source_schedule_id: uuid, target_schedule_id: uuid });
export const omrTemplateSchema = z.object({ code: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/), config: jsonObj });
export const omrIngestSchema = z.object({ schedule_id: uuid, paper_revision_id: uuid, template_id: uuid, idempotency_key: idem, source_ref: z.string().trim().max(300).refine((v) => !/^https?:\/\//i.test(v), "private storage key").optional(), sheets: z.array(z.object({ roll_number: z.string().max(40).nullable().optional(), set_label: z.string().max(1).optional(), responses: z.record(z.string(), z.unknown()) })).min(1).max(2000) });
export const omrResolveSchema = z.object({ action: z.enum(["correct", "reject"]), roll_number: z.string().max(40).optional(), responses: z.record(z.string(), z.unknown()).optional(), note: z.string().trim().min(5).max(500) });
export const exportProfileSchema = z.object({ code: z.string().regex(/^[a-z0-9][a-z0-9_.-]{0,40}$/), board_code: z.string().trim().min(1).max(40), format_version: z.string().trim().min(1).max(40), columns: z.array(z.string()).min(1).max(40) });
export const exportBuildSchema = z.object({ profile_code: z.string(), idempotency_key: idem });
export const adapterSchema = z.object({ status: z.enum(["available", "unavailable"]), contract_version: z.string().trim().max(40).nullable().optional() });
export const adapterRequestSchema = z.object({ operation: z.string().regex(/^[a-z][a-z_]{2,40}$/), entity_type: z.enum(["admit_card_version", "paper_revision", "board_export", "venue", "notification_batch"]), entity_id: uuid, payload: jsonObj.default({}), idempotency_key: idem });
export const adapterAckSchema = z.object({ worker: z.string().min(1).max(80), outcome: z.enum(["succeeded", "failed"]), response_ref: z.string().max(300).optional(), error: z.string().max(500).optional() });
export const adapterCode = z.enum(["documents.m25", "campus.m28", "module.m34"]);

export function createExamOperationsService(db: LedgerDb) {
  const A = (a: LedgerActor) => ({ p_tenant_id: a.tenantId, p_actor_user_id: a.userId });
  const T = (a: LedgerActor) => ({ p_tenant_id: a.tenantId });
  const r = <T>(fn: string, args: Record<string, unknown>) => run(() => call<T>(db, fn, args));
  return {
    markAttendance(a: LedgerActor, sessionId: string, input: unknown) { need(a, "exams:invigilate"); const p = attendanceSchema.parse(input); return r("mark_exam_attendance", { ...A(a), p_session_id: sessionId, p_rows: p.rows, p_reason: p.reason ?? null }); },
    finaliseAttendance(a: LedgerActor, sessionId: string) { need(a, "exams:invigilation_manage"); return r("finalise_exam_attendance", { ...A(a), p_session_id: sessionId }); },
    reportIncident(a: LedgerActor, sessionId: string, input: unknown) { need(a, "exams:invigilate"); const p = incidentSchema.parse(input); return r("report_exam_incident", { ...A(a), p_session_id: sessionId, p_student_id: p.student_id ?? null, p_kind: p.kind, p_severity: p.severity, p_description: p.description }); },
    updateIncident(a: LedgerActor, id: string, input: unknown) { need(a, "exams:invigilation_manage"); const p = incidentUpdateSchema.parse(input); return r("update_exam_incident", { ...A(a), p_incident_id: id, p_action: p.action, p_text: p.text }); },
    openMalpractice(a: LedgerActor, input: unknown) { need(a, "exams:malpractice_manage"); const p = malpracticeOpenSchema.parse(input); return r("open_exam_malpractice_case", { ...A(a), p_session_id: p.session_id, p_student_id: p.student_id, p_allegation_kind: p.allegation_kind, p_summary: p.summary, p_incident_id: p.incident_id ?? null }); },
    assignInvestigator(a: LedgerActor, id: string, input: unknown) { need(a, "exams:malpractice_manage"); const p = investigatorSchema.parse(input); return r("assign_exam_malpractice_investigator", { ...A(a), p_case_id: id, p_investigator_user_id: p.investigator_user_id }); },
    addEvidence(a: LedgerActor, id: string, input: unknown) { need(a, "exams:malpractice_manage"); const p = evidenceSchema.parse(input); return r("add_exam_malpractice_evidence", { ...A(a), p_case_id: id, p_kind: p.kind, p_body: p.body ?? null, p_artifact_ref: p.artifact_ref ?? null }); },
    decideMalpractice(a: LedgerActor, id: string, input: unknown) { need(a, "exams:malpractice_decide"); const p = malpracticeDecisionSchema.parse(input); return r("decide_exam_malpractice_case", { ...A(a), p_case_id: id, p_decision: p.decision, p_penalty_marks: p.penalty_marks ?? null, p_reason: p.reason }); },
    /** A candidate or guardian (permission exams:reevaluation_request_self) appeals; the database checks the identity. Staff appeal on a candidate's behalf with malpractice_manage. */
    appealMalpractice(a: LedgerActor, id: string, input: unknown) {
      const self = a.role === "student" || a.role === "parent"; if (self) need(a, "exams:reevaluation_request_self"); else need(a, "exams:malpractice_manage");
      const p = appealSchema.parse(input); return r("appeal_exam_malpractice_decision", { ...A(a), p_case_id: id, p_reason: p.reason, p_as_candidate: self });
    },
    applyMalpracticePenalty(a: LedgerActor, id: string) { need(a, "exams:malpractice_decide"); return r("apply_exam_malpractice_penalty", { ...A(a), p_case_id: id }); },
    closeMalpractice(a: LedgerActor, id: string) { need(a, "exams:malpractice_decide"); return r("close_exam_malpractice_case", { ...A(a), p_case_id: id }); },
    createRubric(a: LedgerActor, input: unknown) { need(a, "exams:rubric_manage"); const p = rubricSchema.parse(input); return r("create_exam_rubric", { ...A(a), p_code: p.code, p_name: p.name, p_subject_id: p.subject_id, p_class_id: p.class_id ?? null, p_config: p.config }); },
    reviseRubric(a: LedgerActor, id: string, input: unknown) { need(a, "exams:rubric_manage"); const p = rubricReviseSchema.parse(input); return r("revise_exam_rubric", { ...A(a), p_rubric_id: id, p_config: p.config }); },
    approveRubric(a: LedgerActor, versionId: string) { need(a, "exams:rubric_approve"); return r("approve_exam_rubric_version", { ...A(a), p_version_id: versionId }); },
    evaluateRubric(a: LedgerActor, input: unknown) { need(a, "exams:rubric_evaluate"); const p = rubricEvalSchema.parse(input); return r("submit_exam_rubric_evaluation", { ...A(a), p_schedule_id: p.schedule_id, p_student_id: p.student_id, p_rubric_version_id: p.rubric_version_id, p_scores: p.scores, p_comment: p.comment ?? null, p_idempotency_key: p.idempotency_key }); },
    applyRubric(a: LedgerActor, evaluationId: string, input: unknown) { need(a, "exams:marks_exception"); const p = rubricApplySchema.parse(input); return r("apply_exam_rubric_evaluation", { ...A(a), p_evaluation_id: evaluationId, p_component: p.component }); },
    setReevaluationPolicy(a: LedgerActor, termId: string, input: unknown) { need(a, "exams:reevaluation_manage"); const p = reevalPolicySchema.parse(input); return r("set_exam_reevaluation_policy", { ...A(a), p_term_id: termId, p_opens_at: p.opens_at, p_closes_at: p.closes_at, p_max: p.max_requests_per_student, p_kinds: p.allowed_kinds, p_fee_required: p.fee_reference_required }); },
    /** Candidates and guardians use the _self permission; the database confirms they act for that student. */
    requestReevaluation(a: LedgerActor, input: unknown) {
      const self = a.role === "student" || a.role === "parent"; if (self) need(a, "exams:reevaluation_request_self"); else need(a, "exams:reevaluation_manage");
      const p = reevalRequestSchema.parse(input); return r("request_exam_reevaluation", { ...A(a), p_schedule_id: p.schedule_id, p_student_id: p.student_id, p_kind: p.kind, p_reason: p.reason, p_fee_reference: p.fee_reference ?? null, p_as_candidate: self });
    },
    acceptReevaluation(a: LedgerActor, id: string, input: unknown) { need(a, "exams:reevaluation_manage"); const p = reevalAcceptSchema.parse(input); return r("accept_exam_reevaluation", { ...A(a), p_request_id: id, p_assignee_user_id: p.assignee_user_id ?? null, p_reject: p.reject, p_note: p.note ?? null }); },
    evaluateReevaluation(a: LedgerActor, id: string, input: unknown) { need(a, "exams:rubric_evaluate"); const p = reevalEvaluateSchema.parse(input); return r("evaluate_exam_reevaluation", { ...A(a), p_request_id: id, p_new_theory: p.new_theory ?? null, p_new_internal: p.new_internal ?? null, p_reason: p.reason }); },
    applyReevaluation(a: LedgerActor, id: string, input: unknown) { need(a, "exams:reevaluation_approve"); const p = reevalApplySchema.parse(input); return r("apply_exam_reevaluation", { ...A(a), p_request_id: id, p_note: p.note }); },
    withdrawReevaluation(a: LedgerActor, id: string) {
      const self = a.role === "student" || a.role === "parent"; if (self) need(a, "exams:reevaluation_request_self"); else need(a, "exams:reevaluation_manage");
      return r("withdraw_exam_reevaluation", { ...A(a), p_request_id: id, p_as_candidate: self });
    },
    readiness(a: LedgerActor, scheduleId: string) { need(a, "exams:results_handoff"); return r("exam_results_readiness", { ...T(a), p_schedule_id: scheduleId }); },
    createSupplementaryPolicy(a: LedgerActor, input: unknown) { need(a, "exams:supplementary_manage"); const p = supplementaryPolicySchema.parse(input); return r("create_exam_supplementary_policy", { ...A(a), p_source_term: p.source_term_id, p_target_term: p.target_term_id, p_kind: p.kind, p_marks_policy: p.marks_policy, p_max_attempts: p.max_attempts, p_opens_at: p.opens_at, p_closes_at: p.closes_at }); },
    activateSupplementaryPolicy(a: LedgerActor, id: string) { need(a, "exams:supplementary_approve"); return r("activate_exam_supplementary_policy", { ...A(a), p_policy_id: id }); },
    registerSupplementary(a: LedgerActor, policyId: string, input: unknown) { need(a, "exams:supplementary_manage"); const p = supplementaryRegisterSchema.parse(input); return r("register_exam_supplementary_candidate", { ...A(a), p_policy_id: policyId, p_student_id: p.student_id, p_source_schedule_id: p.source_schedule_id, p_target_schedule_id: p.target_schedule_id }); },
    recordSupplementaryOutcome(a: LedgerActor, id: string) { need(a, "exams:supplementary_manage"); return r("record_exam_supplementary_outcome", { ...A(a), p_candidate_id: id }); },
    withdrawSupplementary(a: LedgerActor, id: string, input: unknown) { need(a, "exams:supplementary_manage"); const p = z.object({ reason: note }).parse(input); return r("withdraw_exam_supplementary_candidate", { ...A(a), p_candidate_id: id, p_reason: p.reason }); },
    draftOmrTemplate(a: LedgerActor, input: unknown) { need(a, "exams:omr_manage"); const p = omrTemplateSchema.parse(input); return r("approve_exam_omr_template", { ...A(a), p_code: p.code, p_config: p.config, p_template_id: null }); },
    approveOmrTemplate(a: LedgerActor, id: string) { need(a, "exams:omr_apply"); return r("approve_exam_omr_template", { ...A(a), p_code: "-", p_config: null, p_template_id: id }); },
    ingestOmr(a: LedgerActor, input: unknown) { need(a, "exams:omr_manage"); const p = omrIngestSchema.parse(input); return r("ingest_exam_omr_batch", { ...A(a), p_schedule_id: p.schedule_id, p_revision_id: p.paper_revision_id, p_template_id: p.template_id, p_idempotency_key: p.idempotency_key, p_source_ref: p.source_ref ?? null, p_sheets: p.sheets }); },
    resolveOmrSheet(a: LedgerActor, id: string, input: unknown) { need(a, "exams:omr_manage"); const p = omrResolveSchema.parse(input); return r("resolve_exam_omr_sheet", { ...A(a), p_sheet_id: id, p_action: p.action, p_roll_number: p.roll_number ?? null, p_responses: p.responses ?? null, p_note: p.note }); },
    scoreOmr(a: LedgerActor, id: string) { need(a, "exams:omr_manage"); return r("score_exam_omr_batch", { ...A(a), p_batch_id: id }); },
    applyOmr(a: LedgerActor, id: string) { need(a, "exams:omr_apply"); return r("apply_exam_omr_batch", { ...A(a), p_batch_id: id }); },
    setExportProfile(a: LedgerActor, input: unknown) { need(a, "exams:board_export_approve"); const p = exportProfileSchema.parse(input); return r("upsert_exam_board_export_profile", { ...A(a), p_code: p.code, p_board_code: p.board_code, p_format_version: p.format_version, p_columns: p.columns }); },
    buildExport(a: LedgerActor, termId: string, input: unknown) { need(a, "exams:board_export_manage"); const p = exportBuildSchema.parse(input); return r("build_exam_board_export", { ...A(a), p_term_id: termId, p_profile_code: p.profile_code, p_idempotency_key: p.idempotency_key }); },
    freezeExport(a: LedgerActor, id: string) { need(a, "exams:board_export_approve"); return r("freeze_exam_board_export", { ...A(a), p_export_id: id }); },
    readExport(a: LedgerActor, id: string) { need(a, "exams:board_export_approve"); return r("read_exam_board_export", { ...A(a), p_export_id: id }); },
    setAdapter(a: LedgerActor, code: string, input: unknown) { need(a, "exams:adapter_manage"); const c = adapterCode.parse(code); const p = adapterSchema.parse(input); return r("set_exam_adapter", { ...A(a), p_adapter_code: c, p_status: p.status, p_contract_version: p.contract_version ?? null }); },
    enqueueAdapterRequest(a: LedgerActor, code: string, input: unknown) { need(a, "exams:adapter_manage"); const c = adapterCode.parse(code); const p = adapterRequestSchema.parse(input); return r("enqueue_exam_adapter_request", { ...A(a), p_adapter_code: c, p_operation: p.operation, p_entity_type: p.entity_type, p_entity_id: p.entity_id, p_payload: p.payload, p_idempotency_key: p.idempotency_key }); },
    claimAdapterRequests(a: LedgerActor, code: string, worker: string, limit = 10) { need(a, "exams:adapter_manage"); return r("claim_exam_adapter_requests", { ...T(a), p_adapter_code: adapterCode.parse(code), p_worker: worker, p_limit: limit }); },
    ackAdapterRequest(a: LedgerActor, id: string, input: unknown) { need(a, "exams:adapter_manage"); const p = adapterAckSchema.parse(input); return r("ack_exam_adapter_request", { ...T(a), p_request_id: id, p_worker: p.worker, p_outcome: p.outcome, p_response_ref: p.response_ref ?? null, p_error: p.error ?? null }); },
    completeArtifact(a: LedgerActor, id: string, input: unknown) { need(a, "exams:adapter_manage"); const p = z.object({ artifact_ref: z.string().trim().min(3).max(300).refine((v) => !/^https?:\/\//i.test(v)) }).parse(input); return r("complete_exam_artifact_request", { ...A(a), p_request_id: id, p_artifact_ref: p.artifact_ref }); },
    consumeEvents(a: LedgerActor, handler: string, limit = 50) { need(a, "exams:events_process"); return r("consume_exam_events", { ...T(a), p_handler: z.string().regex(/^[a-z][a-z_.]{2,40}$/).parse(handler), p_limit: limit }); },
    runReevalQueue(a: LedgerActor, limit = 50) { need(a, "exams:events_process"); return r("run_exam_reeval_queue", { ...A(a), p_limit: limit }); },
  };
}
