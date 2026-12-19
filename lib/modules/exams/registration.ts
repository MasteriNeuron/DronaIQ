import { call } from "@/lib/db/rpc";
import { z } from "zod";
import { need, run, type LedgerActor, type LedgerDb } from "./ledger";

/** Module 9 candidate registration, eligibility and admit-card service over the migration 20261219000051 functions. */
const uuid = z.string().uuid();
const subjectsSchema = z.array(z.object({ exam_schedule_id: uuid, component_ids: z.array(uuid).max(50).nullable().optional() })).min(1).max(40);

export const registrationPolicySchema = z.object({
  registration_closes_at: z.string().datetime({ offset: true }).nullable().optional(),
  require_registration: z.boolean(),
  admit_card_instructions: z.string().trim().max(4000).nullable().optional(),
});
export const eligibilityRuleSchema = z.object({
  rule_code: z.string().regex(/^[A-Z][A-Z0-9_]{1,39}$/),
  rule_kind: z.enum(["attendance", "fee", "prior_exam", "admin_approval", "special_permission"]),
  params: z.record(z.string(), z.unknown()).default({}),
  enforcement: z.enum(["off", "warn"]).default("warn"),
  description: z.string().trim().max(500).optional(),
});
export const enforceRuleSchema = z.object({ policy_reference: z.string().trim().min(3).max(300) });
export const registerSchema = z.object({ student_id: uuid, source: z.enum(["admin", "import", "request"]).default("admin"), subjects: subjectsSchema.optional() });
export const populateSchema = z.object({ section_ids: z.array(uuid).max(100).optional() });
export const setSubjectsSchema = z.object({ subjects: subjectsSchema, reason: z.string().trim().min(5).max(500) });
export const withdrawSchema = z.object({ kind: z.enum(["withdrawn", "cancelled"]), reason: z.string().trim().min(5).max(500) });
export const requestExceptionSchema = z.object({
  rule_code: z.string().min(2).max(40),
  type: z.enum(["principal_override", "medical", "attendance", "subject_registration", "late_registration", "other"]),
  reason: z.string().trim().min(10).max(1000), supporting_ref: z.string().trim().min(3).max(300),
});
export const decideExceptionSchema = z.object({
  decision: z.enum(["approved", "rejected", "revoked"]), reason: z.string().trim().min(5).max(500), expires_at: z.string().datetime({ offset: true }).nullable().optional(),
});
export const reissueSchema = z.object({ reason: z.string().trim().min(5).max(500).optional() });
export const artifactSchema = z.object({ artifact_ref: z.string().trim().min(3).max(300).refine((v) => !/^https?:\/\//i.test(v), "a private storage key, not a public URL") });

export function createExamRegistrationService(db: LedgerDb) {
  const A = (a: LedgerActor) => ({ p_tenant_id: a.tenantId, p_actor_user_id: a.userId });
  return {
    async setPolicy(actor: LedgerActor, termId: string, input: unknown) {
      need(actor, "exams:eligibility_configure"); const p = registrationPolicySchema.parse(input);
      return run(() => call(db, "set_exam_registration_policy", { ...A(actor), p_term_id: termId, p_registration_closes_at: p.registration_closes_at ?? null, p_require_registration: p.require_registration, p_admit_card_instructions: p.admit_card_instructions ?? null }));
    },
    async upsertRule(actor: LedgerActor, termId: string, input: unknown) {
      need(actor, "exams:eligibility_configure"); const p = eligibilityRuleSchema.parse(input);
      return run(() => call(db, "upsert_exam_eligibility_rule", { ...A(actor), p_term_id: termId, p_rule_code: p.rule_code, p_rule_kind: p.rule_kind, p_params: p.params, p_enforcement: p.enforcement, p_description: p.description ?? null }));
    },
    /** Blocking enforcement is a second person's verification against a stated policy reference. */
    async enforceRule(actor: LedgerActor, ruleId: string, input: unknown) {
      need(actor, "exams:eligibility_verify"); const p = enforceRuleSchema.parse(input);
      return run(() => call(db, "enforce_exam_eligibility_rule", { ...A(actor), p_rule_id: ruleId, p_policy_reference: p.policy_reference }));
    },
    async register(actor: LedgerActor, termId: string, input: unknown) {
      need(actor, "exams:registration_manage"); const p = registerSchema.parse(input);
      return run(() => call(db, "register_exam_candidate", { ...A(actor), p_term_id: termId, p_student_id: p.student_id, p_source: p.source, p_subjects: p.subjects ?? null }));
    },
    async populate(actor: LedgerActor, termId: string, input: unknown) {
      need(actor, "exams:registration_manage"); const p = populateSchema.parse(input ?? {});
      return run(() => call(db, "populate_exam_registrations", { ...A(actor), p_term_id: termId, p_section_ids: p.section_ids ?? null }));
    },
    async setSubjects(actor: LedgerActor, registrationId: string, input: unknown) {
      need(actor, "exams:registration_manage"); const p = setSubjectsSchema.parse(input);
      return run(() => call(db, "set_exam_registration_subjects", { ...A(actor), p_registration_id: registrationId, p_subjects: p.subjects, p_reason: p.reason }));
    },
    async withdraw(actor: LedgerActor, registrationId: string, input: unknown) {
      need(actor, "exams:registration_manage"); const p = withdrawSchema.parse(input);
      return run(() => call(db, "withdraw_exam_registration", { ...A(actor), p_registration_id: registrationId, p_kind: p.kind, p_reason: p.reason }));
    },
    async evaluate(actor: LedgerActor, registrationId: string) {
      need(actor, "exams:registration_manage");
      return run(() => call(db, "evaluate_exam_registration", { ...A(actor), p_registration_id: registrationId }));
    },
    async evaluateTerm(actor: LedgerActor, termId: string) {
      need(actor, "exams:registration_manage");
      return run(() => call(db, "evaluate_exam_term_registrations", { ...A(actor), p_term_id: termId }));
    },
    async confirm(actor: LedgerActor, registrationId: string) {
      need(actor, "exams:registration_manage");
      return run(() => call(db, "confirm_exam_registration", { ...A(actor), p_registration_id: registrationId }));
    },
    async detail(actor: LedgerActor, registrationId: string) {
      need(actor, "exams:registration_manage");
      return run(() => call(db, "exam_registration_detail", { p_tenant_id: actor.tenantId, p_registration_id: registrationId }));
    },
    async requestException(actor: LedgerActor, registrationId: string, input: unknown) {
      need(actor, "exams:eligibility_request_exception"); const p = requestExceptionSchema.parse(input);
      return run(() => call(db, "request_exam_eligibility_exception", { ...A(actor), p_registration_id: registrationId, p_rule_code: p.rule_code, p_type: p.type, p_reason: p.reason, p_supporting_ref: p.supporting_ref }));
    },
    /** The requester can never decide their own exception; the database enforces that regardless of role. */
    async decideException(actor: LedgerActor, exceptionId: string, input: unknown) {
      need(actor, "exams:eligibility_approve_exception"); const p = decideExceptionSchema.parse(input);
      return run(() => call(db, "decide_exam_eligibility_exception", { ...A(actor), p_exception_id: exceptionId, p_decision: p.decision, p_reason: p.reason, p_expires_at: p.expires_at ?? null }));
    },
    async generateAdmitCard(actor: LedgerActor, registrationId: string, input: unknown) {
      need(actor, "exams:admit_card_manage"); const p = reissueSchema.parse(input ?? {});
      return run(() => call(db, "generate_exam_admit_card", { ...A(actor), p_registration_id: registrationId, p_reason: p.reason ?? null }));
    },
    async generateAdmitCards(actor: LedgerActor, termId: string) {
      need(actor, "exams:admit_card_manage");
      return run(() => call(db, "generate_exam_admit_cards", { ...A(actor), p_term_id: termId }));
    },
    async releaseAdmitCard(actor: LedgerActor, versionId: string) {
      need(actor, "exams:admit_card_release");
      return run(() => call(db, "release_exam_admit_card", { ...A(actor), p_version_id: versionId }));
    },
    async staleAdmitCards(actor: LedgerActor, termId: string) {
      need(actor, "exams:admit_card_manage");
      return run(() => call(db, "exam_admit_cards_stale", { p_tenant_id: actor.tenantId, p_term_id: termId }));
    },
    async attachArtifact(actor: LedgerActor, versionId: string, input: unknown) {
      need(actor, "exams:admit_card_manage"); const p = artifactSchema.parse(input);
      return run(() => call(db, "attach_exam_admit_card_artifact", { ...A(actor), p_version_id: versionId, p_artifact_ref: p.artifact_ref }));
    },
  };
}
