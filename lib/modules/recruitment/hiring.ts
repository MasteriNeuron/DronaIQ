import { createHash, randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { can, type Permission } from "@/lib/auth/rbac";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

/**
 * Module 14 hiring service: thin, permission-checked wrapper over the SECURITY DEFINER functions in migrations 20261220000060/061.
 * The database enforces every invariant (maker-checker, idempotency, locks, consent, retention); this layer adds the permission gate and error mapping.
 * `db` is the service-role client and is never exposed to callers. Candidate personal data leaves only through readCandidate (logged) and the handoff claim.
 */
export interface HiringActor { tenantId: string; userId: string; role: string }
export interface HiringDb extends Rpc { from(table: string): any } // eslint-disable-line @typescript-eslint/no-explicit-any -- supabase query builder; only select is used

const STATUS: Record<string, [number, string]> = {
  P0404: [404, "not_found"], P0409: [409, "conflict"], P0414: [409, "locked"], P0422: [422, "not_ready"],
  "42501": [403, "forbidden"], "22023": [422, "invalid_value"], "22003": [422, "out_of_range"], "23505": [409, "conflict"], "23514": [422, "invalid_value"],
};
export async function run<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); } catch (e) {
    if (e instanceof RpcError) {
      const [status, code] = STATUS[e.code ?? ""] ?? [500, "server_error"];
      throw new ApiError(status, code, status === 500 ? undefined : e.message.replace(/^\w+ failed: /, ""));
    }
    throw e;
  }
}
export function need(actor: HiringActor, p: Permission) { if (!can(actor.role, p)) throw new ApiError(403, "forbidden"); }

const uuid = z.string().uuid();
const note = z.string().trim().min(5).max(500);
const idem = z.string().trim().min(8).max(128);
const code = z.string().regex(/^[A-Z0-9][A-Z0-9_-]{1,31}$/);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ts = z.string().datetime({ offset: true });
const chain = z.array(z.array(z.enum(["principal", "admin_staff", "super_admin"])).min(1).max(4)).min(1).max(3);
const criterion = z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), title: z.string().trim().min(1).max(120), max: z.number().positive().max(1000) });

export const settingsSchema = z.object({
  requisition_chain: chain, offer_chain: chain, handoff_chain: chain,
  offer_extra_level_above_paise: z.number().int().positive().nullable(),
  require_assessment: z.boolean(), require_interview_before_offer: z.boolean(), blind_scoring: z.boolean(),
  min_panel_size: z.number().int().min(1).max(8), offer_valid_days: z.number().int().min(1).max(365),
  retention_days_unsuccessful: z.number().int().min(1).max(3650), talent_pool_days: z.number().int().min(1).max(3650), max_active_applications_per_candidate: z.number().int().min(1).max(50),
  verification_required_kinds: z.array(z.enum(["identity", "education", "employment", "reference", "criminal", "address"])).max(6),
  joining_checklist: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,40}$/)).max(30),
}).partial().strict();
export const planSchema = z.object({ academic_year: z.string().regex(/^\d{4}(-\d{2,4})?$/), department: z.string().trim().min(1).max(80), designation: z.string().trim().min(1).max(80), planned_headcount: z.number().int().min(0).max(1000), current_headcount: z.number().int().min(0).max(1000).default(0), budget_paise: z.number().int().min(0).nullable().optional(), notes: z.string().max(1000).nullable().optional() });
export const requisitionSchema = z.object({ plan_id: uuid.nullable().optional(), department: z.string().trim().min(1).max(80), designation: z.string().trim().min(1).max(80), staff_category: z.enum(["teaching", "non_teaching", "admin"]), employment_type: z.enum(["full_time", "part_time", "contract", "visiting"]).default("full_time"), campus_ref: uuid.nullable().optional(), headcount: z.number().int().min(1).max(100), salary_min_paise: z.number().int().min(0).nullable().optional(), salary_max_paise: z.number().int().min(0).nullable().optional(), justification: z.string().trim().min(10).max(2000), target_join_date: date.nullable().optional() });
export const decisionSchema = z.object({ decision: z.enum(["approve", "reject"]), note });
export const closeSchema = z.object({ kind: z.enum(["cancel", "close"]), reason: note });
export const jdSchema = z.object({ code, title: z.string().trim().min(3).max(120), summary: z.string().trim().min(10).max(2000), responsibilities: z.array(z.string().trim().min(2).max(300)).min(1).max(30), qualifications: z.array(z.string().trim().min(2).max(300)).min(1).max(30) });
export const formSchema = z.object({ code, fields: z.array(z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/), label: z.string().trim().min(1).max(120), type: z.enum(["text", "number", "choice", "boolean", "document"]), required: z.boolean().optional(), options: z.array(z.string().max(80)).min(2).max(30).optional() })).min(1).max(40) });
export const postingSchema = z.object({ requisition_id: uuid, jd_id: uuid, form_id: uuid, channel: z.enum(["internal", "public"]).default("internal"), public_slug: z.string().regex(/^[a-z0-9][a-z0-9-]{5,60}$/).nullable().optional(), vacancies: z.number().int().min(1).max(100), opens_at: ts, closes_at: ts }).refine((v) => Date.parse(v.closes_at) > Date.parse(v.opens_at), { message: "The posting must close after it opens.", path: ["closes_at"] });
export const candidateSchema = z.object({ full_name: z.string().trim().min(2).max(120), email: z.string().email().max(254).nullable().optional(), phone: z.string().regex(/^\+[1-9][0-9]{7,14}$/).nullable().optional(), qualification: z.string().max(200).nullable().optional(), experience_years: z.number().min(0).max(60).nullable().optional(), source: z.enum(["direct", "portal", "referral", "agency", "campus", "walk_in", "talent_pool"]).default("direct"), referrer_user_id: uuid.nullable().optional(), notice_version: z.string().trim().min(1).max(40), consent_processing: z.literal(true), consent_talent_pool: z.boolean().default(false), consent_evidence: z.string().max(200).nullable().optional() });
export const consentSchema = z.object({ purpose: z.enum(["processing", "talent_pool", "background_check", "communication"]), granted: z.boolean(), notice_version: z.string().trim().min(1).max(40), evidence: z.string().max(200).nullable().optional() });
export const documentSchema = z.object({ application_id: uuid.nullable().optional(), doc_type: z.enum(["resume", "id_proof", "address_proof", "qualification_certificates", "experience_letters", "photo", "other", "reference_letter", "police_clearance"]), storage_key: z.string().min(3).max(300).refine((v) => !/^(https?:|data:|\/|[a-z]:\\)/i.test(v) && !v.includes(".."), "must be a private storage key, never a URL"), sha256: z.string().regex(/^[0-9a-f]{64}$/), mime_type: z.enum(["application/pdf", "image/jpeg", "image/png", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]), size_bytes: z.number().int().min(1).max(10485760) });
export const purposeSchema = z.object({ purpose: z.string().trim().min(5).max(200), include_documents: z.boolean().default(false) });
export const applicationSchema = z.object({ posting_id: uuid, candidate_id: uuid, answers: z.record(z.string(), z.unknown()).default({}), idempotency_key: idem });
export const moveSchema = z.object({ to_stage: z.enum(["screening", "shortlisted", "assessment", "interview", "rejected", "withdrawn", "talent_pool"]), reason: z.string().trim().max(500).optional(), reason_code: z.string().regex(/^[a-z][a-z0-9_]{2,40}$/).optional(), expected_version: z.number().int().min(1).optional() });
export const screenSchema = z.object({ posting_id: uuid, min_experience: z.number().min(0).max(60).nullable().optional(), qualification_contains: z.string().trim().max(60).nullable().optional(), answer_equals: z.record(z.string(), z.unknown()).nullable().optional(), apply: z.boolean().default(false) });
export const reasonSchema = z.object({ reason: note });
export const tokenTtl = z.object({ ttl_hours: z.number().int().min(1).max(720).default(72) });
export const templateSchema = z.object({ code, criteria: z.array(criterion).min(1).max(20) });
export const assessTemplateSchema = templateSchema.extend({ kind: z.enum(["written_test", "subject_test", "demo_lesson", "typing_test", "practical", "psychometric"]), max_score: z.number().positive().max(10000), pass_score: z.number().min(0).max(10000) }).refine((v) => v.pass_score <= v.max_score, "pass_score cannot exceed max_score");
export const assignAssessSchema = z.object({ template_id: uuid, due_at: ts.nullable().optional() });
export const scoreSchema = z.object({ scores: z.record(z.string(), z.number().min(0)) });
export const interviewSchema = z.object({ template_id: uuid, mode: z.enum(["in_person", "video", "phone", "demo_lesson"]), starts_at: ts, ends_at: ts, location_ref: z.string().max(200).nullable().optional(), panel: z.array(z.object({ user_id: uuid, role: z.enum(["lead", "member", "observer"]).default("member") })).min(1).max(8)  }).refine((v) => Date.parse(v.ends_at) > Date.parse(v.starts_at), { message: "The interview must end after it starts.", path: ["ends_at"] });
export const rescheduleSchema = z.object({ starts_at: ts, ends_at: ts, reason: note, expected_version: z.number().int().min(1)  }).refine((v) => Date.parse(v.ends_at) > Date.parse(v.starts_at), { message: "The interview must end after it starts.", path: ["ends_at"] });
export const cancelInterviewSchema = z.object({ kind: z.enum(["cancelled", "no_show"]).default("cancelled"), reason: note });
export const panelResponseSchema = z.object({ response: z.enum(["accepted", "declined"]), conflict: z.boolean().default(false) });
export const scorecardSchema = z.object({ scores: z.record(z.string(), z.number().min(0)), recommendation: z.enum(["strong_yes", "yes", "no", "strong_no"]), comments: z.string().max(2000).nullable().optional() });
export const offerSchema = z.object({ components: z.array(z.object({ code: z.string().regex(/^[a-z][a-z0-9_]{1,30}$/), annual_paise: z.number().int().positive() })).min(1).max(20), designation: z.string().trim().min(1).max(80), joining_date: date });
export const releaseOfferSchema = z.object({ letter_ref: z.string().min(3).max(300).refine((v) => !/^(https?:|data:|\/)/i.test(v) && !v.includes(".."), "private storage key").nullable().optional(), ttl_hours: z.number().int().min(1).max(720).optional() });
export const offerResponseSchema = z.object({ decision: z.enum(["accept", "decline"]), evidence: z.string().trim().min(5).max(500) });
export const tokenResponseSchema = z.object({ token: z.string().min(32).max(200), decision: z.enum(["accept", "decline"]), note: z.string().max(500).nullable().optional() });
export const verificationAddSchema = z.object({ kind: z.enum(["identity", "education", "employment", "reference", "criminal", "address"]), required: z.boolean().default(true) });
export const verificationResultSchema = z.object({ result: z.enum(["in_progress", "clear", "adverse"]), summary: z.string().max(1000).nullable().optional(), vendor_ref: z.string().max(100).nullable().optional() });
export const adverseSchema = z.object({ decision: z.enum(["proceed", "reject"]), note });
export const referenceSchema = z.object({ referee_name: z.string().trim().min(2).max(120), referee_contact: z.string().trim().max(254).nullable().optional(), relationship: z.string().trim().min(2).max(80) });
export const referenceResultSchema = z.object({ outcome: z.enum(["received", "unreachable"]), rating: z.number().int().min(1).max(5).nullable().optional(), comments: z.string().max(1000).nullable().optional() });
export const joiningItemSchema = z.object({ status: z.enum(["received", "verified", "waived", "rejected"]), document_id: uuid.nullable().optional(), note: z.string().max(500).nullable().optional() });
export const documentReviewSchema = z.object({ decision: z.enum(["accepted", "rejected"]) });
export const claimSchema = z.object({ worker: z.string().trim().min(1).max(80), limit: z.number().int().min(1).max(50).default(10), lease_seconds: z.number().int().min(10).max(3600).default(300) });
export const handoffAckSchema = z.object({ m13_employee_ref: z.string().trim().min(3).max(80), payload_sha256: z.string().regex(/^[0-9a-f]{64}$/) });
export const handoffFailSchema = z.object({ error: z.string().trim().max(300).default("delivery failed") });
export const outboxCompleteSchema = z.object({ ok: z.boolean(), error: z.string().max(300).nullable().optional() });
export const messageSchema = z.object({ template_key: z.enum(["application_received", "interview_invited", "interview_rescheduled", "application_rejected", "offer_released", "verification_requested", "joining_instructions", "custom"]), idempotency_key: idem });
export const adapterSchema = z.object({ status: z.enum(["unavailable", "available", "disabled"]), note: z.string().max(500).nullable().optional() });
export const poolSchema = z.object({ application_id: uuid.nullable().optional(), tags: z.array(z.string().regex(/^[a-z][a-z0-9_]{1,30}$/)).max(10).default([]), note: z.string().max(500).nullable().optional() });
export const costSchema = z.object({ requisition_id: uuid, category: z.enum(["advertising", "agency_fee", "assessment", "background_check", "travel", "referral_bonus", "other"]), amount_paise: z.number().int().positive(), incurred_on: date, note: z.string().max(300).nullable().optional() });
export const retentionSchema = z.object({ dry_run: z.boolean().default(true) });

/** Read-only listings: table -> [permission, columns]. Personal-data tables are deliberately absent; they have no select grant either. */
const LISTS: Record<string, [Permission, string]> = {
  plans: ["rec:read", "*"], requisitions: ["rec:read", "*"], job_descriptions: ["rec:read", "*"], application_forms: ["rec:read", "*"], postings: ["rec:read", "*"],
  scorecard_templates: ["rec:read", "*"], assessment_templates: ["rec:read", "*"], interviews: ["rec:interview_manage", "*"], assessments: ["rec:assessment_manage", "*"],
  offers: ["rec:offer_manage", "id,tenant_id,code,application_id,ctc_paise,designation,joining_date,valid_until,status,released_at,responded_at,responded_via,version,created_at"],
  verification_checks: ["rec:verification_manage", "*"], joining_items: ["rec:joining_manage", "*"], talent_pool: ["rec:talent_manage", "id,tenant_id,candidate_id,tags,status,added_at,expires_at"],
  costs: ["rec:cost_manage", "*"], outbox: ["rec:comms_manage", "*"], adapters: ["rec:adapter_manage", "*"], approvals: ["rec:read", "*"], application_events: ["rec:read", "*"],
};
const TABLE: Record<string, string> = { plans: "rec_workforce_plans", requisitions: "rec_requisitions", job_descriptions: "rec_job_descriptions", application_forms: "rec_application_forms", postings: "rec_postings", scorecard_templates: "rec_scorecard_templates", assessment_templates: "rec_assessment_templates", interviews: "rec_interviews", assessments: "rec_assessments", offers: "rec_offers", verification_checks: "rec_verification_checks", joining_items: "rec_joining_items", talent_pool: "rec_talent_pool", costs: "rec_costs", outbox: "rec_outbox", adapters: "rec_external_adapters", approvals: "rec_approvals", application_events: "rec_application_events" };
export const LIST_KEYS = Object.keys(LISTS);
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const newToken = () => randomBytes(32).toString("base64url");

export function createHiringService(db: HiringDb) {
  const A = (a: HiringActor) => ({ p_tenant_id: a.tenantId, p_actor_user_id: a.userId });
  const T = (a: HiringActor) => ({ p_tenant_id: a.tenantId });
  const r = <T>(fn: string, args: Record<string, unknown>) => run(() => call<T>(db, fn, args));
  return {
    // ---- configuration
    async getSettings(a: HiringActor) { need(a, "rec:read"); const { data } = await db.from("rec_settings").select("config,version").eq("tenant_id", a.tenantId).maybeSingle(); return { config: data?.config ?? {}, version: data?.version ?? 0 }; },
    setSettings(a: HiringActor, input: unknown) { need(a, "rec:plan_approve"); return r("set_rec_settings", { ...A(a), p_config: settingsSchema.parse(input) }); },
    setAdapter(a: HiringActor, key: string, input: unknown) { need(a, "rec:adapter_manage"); const p = adapterSchema.parse(input); return r("set_rec_adapter", { ...A(a), p_adapter_key: key, p_status: p.status, p_note: p.note ?? null }); },
    async list(a: HiringActor, what: string, filters: Record<string, string | undefined> = {}) {
      const def = LISTS[what]; if (!def) throw new ApiError(404, "not_found"); need(a, def[0]);
      let q = db.from(TABLE[what]!).select(def[1]).eq("tenant_id", a.tenantId).limit(Math.min(Number(filters.limit) || 200, 500));
      for (const k of ["status", "application_id", "requisition_id", "posting_id", "entity_id", "entity_type"]) if (filters[k]) q = q.eq(k, filters[k]);
      const { data, error } = await q; if (error) throw new ApiError(500, "server_error"); return { items: data ?? [] };
    },
    // ---- workforce planning and requisitions
    savePlan(a: HiringActor, input: unknown) { need(a, "rec:plan_manage"); const p = planSchema.parse(input); return r("upsert_rec_workforce_plan", { ...A(a), p_academic_year: p.academic_year, p_department: p.department, p_designation: p.designation, p_planned: p.planned_headcount, p_current: p.current_headcount, p_budget_paise: p.budget_paise ?? null, p_notes: p.notes ?? null }); },
    approvePlan(a: HiringActor, id: string) { need(a, "rec:plan_approve"); return r("approve_rec_workforce_plan", { ...A(a), p_plan_id: id }); },
    createRequisition(a: HiringActor, input: unknown) { need(a, "rec:requisition_manage"); const p = requisitionSchema.parse(input); return r("create_rec_requisition", { ...A(a), p_plan_id: p.plan_id ?? null, p_department: p.department, p_designation: p.designation, p_staff_category: p.staff_category, p_employment_type: p.employment_type, p_campus_ref: p.campus_ref ?? null, p_headcount: p.headcount, p_salary_min_paise: p.salary_min_paise ?? null, p_salary_max_paise: p.salary_max_paise ?? null, p_justification: p.justification, p_target_join_date: p.target_join_date ?? null }); },
    submitRequisition(a: HiringActor, id: string) { need(a, "rec:requisition_manage"); return r("submit_rec_requisition", { ...A(a), p_requisition_id: id }); },
    decideRequisition(a: HiringActor, id: string, input: unknown) { need(a, "rec:requisition_approve"); const p = decisionSchema.parse(input); return r("decide_rec_requisition", { ...A(a), p_requisition_id: id, p_decision: p.decision, p_note: p.note }); },
    closeRequisition(a: HiringActor, id: string, input: unknown) { need(a, "rec:requisition_manage"); const p = closeSchema.parse(input); return r("close_rec_requisition", { ...A(a), p_requisition_id: id, p_kind: p.kind, p_reason: p.reason }); },
    // ---- job descriptions, forms, postings
    saveJobDescription(a: HiringActor, input: unknown) { need(a, "rec:template_manage"); const p = jdSchema.parse(input); return r("save_rec_job_description", { ...A(a), p_code: p.code, p_title: p.title, p_summary: p.summary, p_responsibilities: p.responsibilities, p_qualifications: p.qualifications }); },
    approveJobDescription(a: HiringActor, id: string) { need(a, "rec:template_approve"); return r("approve_rec_job_description", { ...A(a), p_jd_id: id }); },
    saveForm(a: HiringActor, input: unknown) { need(a, "rec:template_manage"); const p = formSchema.parse(input); return r("save_rec_application_form", { ...A(a), p_code: p.code, p_fields: p.fields }); },
    approveForm(a: HiringActor, id: string) { need(a, "rec:template_approve"); return r("approve_rec_application_form", { ...A(a), p_form_id: id }); },
    createPosting(a: HiringActor, input: unknown) { need(a, "rec:posting_manage"); const p = postingSchema.parse(input); return r("create_rec_posting", { ...A(a), p_requisition_id: p.requisition_id, p_jd_id: p.jd_id, p_form_id: p.form_id, p_channel: p.channel, p_public_slug: p.public_slug ?? null, p_vacancies: p.vacancies, p_opens_at: p.opens_at, p_closes_at: p.closes_at }); },
    publishPosting(a: HiringActor, id: string) { need(a, "rec:posting_manage"); return r("publish_rec_posting", { ...A(a), p_posting_id: id }); },
    closePosting(a: HiringActor, id: string) { need(a, "rec:posting_manage"); return r("close_rec_posting", { ...A(a), p_posting_id: id }); },
    // ---- candidates (personal data)
    registerCandidate(a: HiringActor, input: unknown) { need(a, "rec:candidate_manage"); const p = candidateSchema.parse(input); return r("register_rec_candidate", { ...A(a), p_full_name: p.full_name, p_email: p.email ?? null, p_phone: p.phone ?? null, p_qualification: p.qualification ?? null, p_experience_years: p.experience_years ?? null, p_source: p.source, p_referrer_user_id: p.referrer_user_id ?? null, p_notice_version: p.notice_version, p_consent_processing: p.consent_processing, p_consent_talent_pool: p.consent_talent_pool, p_consent_evidence: p.consent_evidence ?? null }); },
    recordConsent(a: HiringActor, id: string, input: unknown) { need(a, "rec:candidate_manage"); const p = consentSchema.parse(input); return r("record_rec_consent", { ...A(a), p_candidate_id: id, p_purpose: p.purpose, p_granted: p.granted, p_notice_version: p.notice_version, p_evidence: p.evidence ?? null }); },
    /** The only way contact details and document keys are read. Every call is logged with its purpose. */
    readCandidate(a: HiringActor, id: string, input: unknown) { need(a, "rec:candidate_pii"); const p = purposeSchema.parse(input); return r("read_rec_candidate", { ...A(a), p_candidate_id: id, p_purpose: p.purpose, p_include_documents: p.include_documents }); },
    /** Returns the private object key the client must upload to. Uploading itself is Module 25's storage (adapter documented as unverified). */
    prepareUpload(a: HiringActor, candidateId: string) { need(a, "rec:candidate_manage"); return { storage_key: `recruitment/${a.tenantId}/${candidateId}/${randomUUID()}`, max_bytes: 10485760, allowed_mime: documentSchema.shape.mime_type.options }; },
    addDocument(a: HiringActor, id: string, input: unknown) { need(a, "rec:candidate_manage"); const p = documentSchema.parse(input); if (!p.storage_key.startsWith(`recruitment/${a.tenantId}/${id}/`)) throw new ApiError(422, "invalid_value", "storage key must come from prepare-upload for this candidate"); return r("add_rec_candidate_document", { ...A(a), p_candidate_id: id, p_application_id: p.application_id ?? null, p_doc_type: p.doc_type, p_storage_key: p.storage_key, p_sha256: p.sha256, p_mime_type: p.mime_type, p_size_bytes: p.size_bytes, p_uploaded_via: "staff" }); },
    reviewDocument(a: HiringActor, docId: string, input: unknown) { need(a, "rec:screen"); const p = documentReviewSchema.parse(input); return r("review_rec_candidate_document", { ...A(a), p_document_id: docId, p_decision: p.decision }); },
    async issueToken(a: HiringActor, candidateId: string, applicationId: string | null, purpose: "document_upload" | "consent" | "status", input: unknown) {
      need(a, "rec:candidate_manage"); const t = tokenTtl.parse(input ?? {}); const token = newToken();
      await r("issue_rec_candidate_token", { ...A(a), p_candidate_id: candidateId, p_application_id: applicationId, p_purpose: purpose, p_token_sha256: sha(token), p_ttl_hours: t.ttl_hours });
      return { token, expires_in_hours: t.ttl_hours };   // shown once; only the hash is stored
    },
    issueTokenFromBody(a: HiringActor, candidateId: string, input: unknown) { const p = z.object({ purpose: z.enum(["document_upload", "consent", "status"]), application_id: uuid.nullable().optional(), ttl_hours: z.number().int().min(1).max(720).default(72) }).parse(input); return this.issueToken(a, candidateId, p.application_id ?? null, p.purpose, { ttl_hours: p.ttl_hours }); },
    eraseCandidate(a: HiringActor, id: string, input: unknown) { need(a, "rec:retention_run"); const p = reasonSchema.parse(input); return r("erase_rec_candidate", { ...A(a), p_candidate_id: id, p_reason: p.reason }); },
    runRetention(a: HiringActor, input: unknown) { need(a, "rec:retention_run"); const p = retentionSchema.parse(input ?? {}); return r("run_rec_retention", { ...A(a), p_dry_run: p.dry_run }); },
    // ---- applications and screening
    submitApplication(a: HiringActor, input: unknown) { need(a, "rec:candidate_manage"); const p = applicationSchema.parse(input); return r("submit_rec_application", { ...A(a), p_posting_id: p.posting_id, p_candidate_id: p.candidate_id, p_answers: p.answers, p_idempotency_key: p.idempotency_key }); },
    listApplications(a: HiringActor, f: { posting_id?: string; stage?: string; limit?: number }) { need(a, "rec:read"); return r("list_rec_applications", { ...T(a), p_posting_id: f.posting_id ?? null, p_stage: f.stage ?? null, p_limit: f.limit ?? 100 }); },
    moveApplication(a: HiringActor, id: string, input: unknown) { need(a, "rec:screen"); const p = moveSchema.parse(input); return r("move_rec_application", { ...A(a), p_application_id: id, p_to_stage: p.to_stage, p_reason: p.reason ?? null, p_reason_code: p.reason_code ?? null, p_expected_version: p.expected_version ?? null }); },
    withdrawApplication(a: HiringActor, id: string, input: unknown) { need(a, "rec:candidate_manage"); const p = reasonSchema.parse(input); return r("withdraw_rec_application", { ...A(a), p_application_id: id, p_reason: p.reason }); },
    screen(a: HiringActor, input: unknown) { need(a, "rec:screen"); const p = screenSchema.parse(input); return r("screen_rec_applications", { ...A(a), p_posting_id: p.posting_id, p_min_experience: p.min_experience ?? null, p_qualification_contains: p.qualification_contains ?? null, p_answer_equals: p.answer_equals ?? null, p_apply: p.apply }); },
    // ---- assessments
    saveAssessmentTemplate(a: HiringActor, input: unknown) { need(a, "rec:template_manage"); const p = assessTemplateSchema.parse(input); return r("save_rec_assessment_template", { ...A(a), p_code: p.code, p_kind: p.kind, p_criteria: p.criteria, p_max_score: p.max_score, p_pass_score: p.pass_score }); },
    approveAssessmentTemplate(a: HiringActor, id: string) { need(a, "rec:template_approve"); return r("approve_rec_assessment_template", { ...A(a), p_template_id: id }); },
    assignAssessment(a: HiringActor, appId: string, input: unknown) { need(a, "rec:assessment_manage"); const p = assignAssessSchema.parse(input); return r("assign_rec_assessment", { ...A(a), p_application_id: appId, p_template_id: p.template_id, p_due_at: p.due_at ?? null }); },
    scoreAssessment(a: HiringActor, id: string, input: unknown) { need(a, "rec:assessment_manage"); const p = scoreSchema.parse(input); return r("score_rec_assessment", { ...A(a), p_assessment_id: id, p_scores: p.scores }); },
    waiveAssessment(a: HiringActor, id: string, input: unknown) { need(a, "rec:assessment_manage"); const p = reasonSchema.parse(input); return r("waive_rec_assessment", { ...A(a), p_assessment_id: id, p_reason: p.reason }); },
    // ---- interviews
    saveScorecardTemplate(a: HiringActor, input: unknown) { need(a, "rec:template_manage"); const p = templateSchema.parse(input); return r("save_rec_scorecard_template", { ...A(a), p_code: p.code, p_criteria: p.criteria }); },
    approveScorecardTemplate(a: HiringActor, id: string) { need(a, "rec:template_approve"); return r("approve_rec_scorecard_template", { ...A(a), p_template_id: id }); },
    scheduleInterview(a: HiringActor, appId: string, input: unknown) { need(a, "rec:interview_manage"); const p = interviewSchema.parse(input); return r("schedule_rec_interview", { ...A(a), p_application_id: appId, p_template_id: p.template_id, p_mode: p.mode, p_starts_at: p.starts_at, p_ends_at: p.ends_at, p_location_ref: p.location_ref ?? null, p_panel: p.panel }); },
    rescheduleInterview(a: HiringActor, id: string, input: unknown) { need(a, "rec:interview_manage"); const p = rescheduleSchema.parse(input); return r("reschedule_rec_interview", { ...A(a), p_interview_id: id, p_starts_at: p.starts_at, p_ends_at: p.ends_at, p_reason: p.reason, p_expected_version: p.expected_version }); },
    cancelInterview(a: HiringActor, id: string, input: unknown) { need(a, "rec:interview_manage"); const p = cancelInterviewSchema.parse(input); return r("cancel_rec_interview", { ...A(a), p_interview_id: id, p_kind: p.kind, p_reason: p.reason }); },
    respondPanel(a: HiringActor, id: string, input: unknown) { need(a, "rec:interview_score"); const p = panelResponseSchema.parse(input); return r("respond_rec_panel", { ...A(a), p_interview_id: id, p_response: p.response, p_conflict: p.conflict }); },
    panelView(a: HiringActor, id: string) { need(a, "rec:interview_score"); return r("panel_view_rec_application", { ...A(a), p_interview_id: id }); },
    submitScorecard(a: HiringActor, id: string, input: unknown) { need(a, "rec:interview_score"); const p = scorecardSchema.parse(input); return r("submit_rec_scorecard", { ...A(a), p_interview_id: id, p_scores: p.scores, p_recommendation: p.recommendation, p_comments: p.comments ?? null }); },
    completeInterview(a: HiringActor, id: string) { need(a, "rec:interview_manage"); return r("complete_rec_interview", { ...A(a), p_interview_id: id }); },
    // ---- offers
    createOffer(a: HiringActor, appId: string, input: unknown) { need(a, "rec:offer_manage"); const p = offerSchema.parse(input); return r("create_rec_offer", { ...A(a), p_application_id: appId, p_components: p.components, p_designation: p.designation, p_joining_date: p.joining_date }); },
    decideOffer(a: HiringActor, id: string, input: unknown) { need(a, "rec:offer_approve"); const p = decisionSchema.parse(input); return r("decide_rec_offer", { ...A(a), p_offer_id: id, p_decision: p.decision, p_note: p.note }); },
    /** Releases the offer; the one-time response token is returned once so Module 18 (or staff) can deliver the link. Only its hash is stored. */
    async releaseOffer(a: HiringActor, id: string, input: unknown) {
      need(a, "rec:offer_manage"); const p = releaseOfferSchema.parse(input ?? {}); const token = newToken();
      const res = await r<Record<string, unknown>>("release_rec_offer", { ...A(a), p_offer_id: id, p_token_sha256: sha(token), p_letter_ref: p.letter_ref ?? null });
      return res.replayed ? res : { ...res, response_token: token };
    },
    recordOfferResponse(a: HiringActor, id: string, input: unknown) { need(a, "rec:offer_manage"); const p = offerResponseSchema.parse(input); return r("record_rec_offer_response", { ...A(a), p_offer_id: id, p_decision: p.decision, p_evidence: p.evidence }); },
    withdrawOffer(a: HiringActor, id: string, input: unknown) { need(a, "rec:offer_manage"); const p = reasonSchema.parse(input); return r("withdraw_rec_offer", { ...A(a), p_offer_id: id, p_reason: p.reason }); },
    expireOffers(a: HiringActor) { need(a, "rec:offer_manage"); return r("expire_rec_offers", A(a)); },
    /** Candidate-facing (no session): the token is the credential. Called by the public route only. */
    respondByToken(input: unknown) { const p = tokenResponseSchema.parse(input); return r("respond_rec_offer_by_token", { p_token_sha256: sha(p.token), p_decision: p.decision, p_note: p.note ?? null }); },
    // ---- verification, references, joining
    addVerification(a: HiringActor, appId: string, input: unknown) { need(a, "rec:verification_manage"); const p = verificationAddSchema.parse(input); return r("add_rec_verification_check", { ...A(a), p_application_id: appId, p_kind: p.kind, p_required: p.required }); },
    recordVerification(a: HiringActor, id: string, input: unknown) { need(a, "rec:verification_manage"); const p = verificationResultSchema.parse(input); return r("record_rec_verification", { ...A(a), p_check_id: id, p_result: p.result, p_summary: p.summary ?? null, p_vendor_ref: p.vendor_ref ?? null }); },
    reviewAdverse(a: HiringActor, id: string, input: unknown) { need(a, "rec:offer_approve"); const p = adverseSchema.parse(input); return r("review_rec_adverse_verification", { ...A(a), p_check_id: id, p_decision: p.decision, p_note: p.note }); },
    waiveVerification(a: HiringActor, id: string, input: unknown) { need(a, "rec:offer_approve"); const p = reasonSchema.parse(input); return r("waive_rec_verification", { ...A(a), p_check_id: id, p_reason: p.reason }); },
    completeVerification(a: HiringActor, appId: string) { need(a, "rec:verification_manage"); return r("complete_rec_verification", { ...A(a), p_application_id: appId }); },
    addReference(a: HiringActor, appId: string, input: unknown) { need(a, "rec:verification_manage"); const p = referenceSchema.parse(input); return r("add_rec_reference", { ...A(a), p_application_id: appId, p_referee_name: p.referee_name, p_referee_contact: p.referee_contact ?? null, p_relationship: p.relationship }); },
    recordReference(a: HiringActor, id: string, input: unknown) { need(a, "rec:verification_manage"); const p = referenceResultSchema.parse(input); return r("record_rec_reference", { ...A(a), p_reference_id: id, p_outcome: p.outcome, p_rating: p.rating ?? null, p_comments: p.comments ?? null }); },
    updateJoiningItem(a: HiringActor, appId: string, item: string, input: unknown) { need(a, "rec:joining_manage"); const p = joiningItemSchema.parse(input); return r("update_rec_joining_item", { ...A(a), p_application_id: appId, p_item_code: item, p_status: p.status, p_document_id: p.document_id ?? null, p_note: p.note ?? null }); },
    markJoiningReady(a: HiringActor, appId: string) { need(a, "rec:joining_manage"); return r("mark_rec_joining_ready", { ...A(a), p_application_id: appId }); },
    // ---- Module 13 handoff (contract recruitment-onboarding-handoff.v1)
    requestHandoff(a: HiringActor, appId: string) { need(a, "rec:joining_manage"); return r("request_rec_onboarding_handoff", { ...A(a), p_application_id: appId }); },
    decideHandoff(a: HiringActor, id: string, input: unknown) { need(a, "rec:handoff_approve"); const p = decisionSchema.parse(input); return r("decide_rec_handoff", { ...A(a), p_handoff_id: id, p_decision: p.decision, p_note: p.note }); },
    listHandoffs(a: HiringActor, status?: string) { need(a, "rec:joining_manage"); return r("list_rec_handoffs", { ...T(a), p_status: status ?? null }); },
    claimHandoffs(a: HiringActor, input: unknown) { need(a, "rec:adapter_manage"); const p = claimSchema.parse(input ?? {}); return r("claim_rec_handoffs", { ...T(a), p_worker: p.worker, p_limit: p.limit, p_lease_seconds: p.lease_seconds }); },
    ackHandoff(a: HiringActor, id: string, input: unknown) { need(a, "rec:adapter_manage"); const p = handoffAckSchema.parse(input); return r("ack_rec_handoff", { ...T(a), p_handoff_id: id, p_m13_employee_ref: p.m13_employee_ref, p_payload_sha256: p.payload_sha256 }); },
    failHandoff(a: HiringActor, id: string, input: unknown) { need(a, "rec:adapter_manage"); const p = handoffFailSchema.parse(input ?? {}); return r("fail_rec_handoff", { ...T(a), p_handoff_id: id, p_error: p.error }); },
    requeueHandoff(a: HiringActor, id: string, input: unknown) { need(a, "rec:adapter_manage"); const p = reasonSchema.parse(input); return r("requeue_rec_handoff", { ...A(a), p_handoff_id: id, p_note: p.reason }); },
    // ---- Module 18 outbox
    enqueueMessage(a: HiringActor, appId: string, input: unknown) { need(a, "rec:comms_manage"); const p = messageSchema.parse(input); return r("enqueue_rec_message", { ...A(a), p_application_id: appId, p_template_key: p.template_key, p_idempotency_key: p.idempotency_key }); },
    claimOutbox(a: HiringActor, input: unknown) { need(a, "rec:adapter_manage"); const p = claimSchema.parse(input ?? {}); return r("claim_rec_outbox", { ...T(a), p_worker: p.worker, p_limit: p.limit, p_lease_seconds: p.lease_seconds }); },
    completeOutbox(a: HiringActor, id: string, input: unknown) { need(a, "rec:adapter_manage"); const p = outboxCompleteSchema.parse(input); return r("complete_rec_outbox", { ...T(a), p_message_id: id, p_ok: p.ok, p_error: p.error ?? null }); },
    // ---- talent pool, cost, analytics
    addToPool(a: HiringActor, candidateId: string, input: unknown) { need(a, "rec:talent_manage"); const p = poolSchema.parse(input ?? {}); return r("add_rec_talent_pool", { ...A(a), p_candidate_id: candidateId, p_application_id: p.application_id ?? null, p_tags: p.tags, p_note: p.note ?? null }); },
    removeFromPool(a: HiringActor, candidateId: string, input: unknown) { need(a, "rec:talent_manage"); const p = reasonSchema.parse(input); return r("remove_rec_talent_pool", { ...A(a), p_candidate_id: candidateId, p_reason: p.reason }); },
    searchPool(a: HiringActor, f: { tag?: string; min_experience?: number }) { need(a, "rec:talent_manage"); return r("search_rec_talent_pool", { ...T(a), p_tag: f.tag ?? null, p_min_experience: f.min_experience ?? null }); },
    recordCost(a: HiringActor, input: unknown) { need(a, "rec:cost_manage"); const p = costSchema.parse(input); return r("record_rec_cost", { ...A(a), p_requisition_id: p.requisition_id, p_category: p.category, p_amount_paise: p.amount_paise, p_incurred_on: p.incurred_on, p_note: p.note ?? null }); },
    voidCost(a: HiringActor, id: string, input: unknown) { need(a, "rec:cost_manage"); const p = reasonSchema.parse(input); return r("void_rec_cost", { ...A(a), p_cost_id: id, p_reason: p.reason }); },
    vacancyStatus(a: HiringActor) { need(a, "rec:reports_read"); return r("rec_vacancy_status", T(a)); },
    funnel(a: HiringActor, requisitionId?: string) { need(a, "rec:reports_read"); return r("rec_funnel", { ...T(a), p_requisition_id: requisitionId ?? null }); },
    timeToHire(a: HiringActor, f: { from?: string; to?: string }) { need(a, "rec:reports_read"); return r("rec_time_to_hire", { ...T(a), p_from: f.from ?? null, p_to: f.to ?? null }); },
    hiringCost(a: HiringActor, requisitionId?: string) { need(a, "rec:reports_read"); return r("rec_hiring_cost", { ...T(a), p_requisition_id: requisitionId ?? null }); },
    sourceReport(a: HiringActor) { need(a, "rec:reports_read"); return r("rec_source_report", T(a)); },
    async report(a: HiringActor) { need(a, "rec:reports_read"); const [vacancies, funnel, tth, cost, sources] = await Promise.all([r("rec_vacancy_status", T(a)), r("rec_funnel", { ...T(a), p_requisition_id: null }), r("rec_time_to_hire", { ...T(a), p_from: null, p_to: null }), r("rec_hiring_cost", { ...T(a), p_requisition_id: null }), r("rec_source_report", T(a))]); return { vacancies, funnel, time_to_hire: tth, hiring_cost: cost, sources }; },
  };
}
export type HiringService = ReturnType<typeof createHiringService>;
