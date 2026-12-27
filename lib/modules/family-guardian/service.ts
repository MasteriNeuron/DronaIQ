import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { can, type Permission } from "@/lib/auth/rbac";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { evaluateFamilyInsights, summariseRun } from "./insights";
import { istToday } from "@/lib/admin/format";

/**
 * Module 4 service: a thin, permission-checked wrapper over the SECURITY DEFINER functions in migrations 20261221000070-073.
 * The database enforces every invariant (verification, maker-checker, custody restrictions, consent ledger, idempotency, locks); this layer adds the permission
 * gate, input validation and error mapping. `db` is the service-role client and is never exposed to callers.
 */
export interface FamilyActor { tenantId: string; userId: string; role: string }
export interface FamilyDb extends Rpc { from(table: string): any } // eslint-disable-line @typescript-eslint/no-explicit-any -- supabase query builder; only select is used

const STATUS: Record<string, [number, string]> = {
  P0404: [404, "not_found"], P0409: [409, "conflict"], P0414: [409, "locked"], P0422: [422, "not_ready"],
  "42501": [403, "forbidden"], "22023": [422, "invalid_value"], "22003": [422, "out_of_range"], "23505": [409, "conflict"], "23514": [422, "invalid_value"], "23503": [422, "invalid_reference"],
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
export function need(actor: FamilyActor, p: Permission) { if (!can(actor.role, p)) throw new ApiError(403, "forbidden"); }

const uuid = z.string().uuid();
const note = z.string().trim().min(3).max(500);
const idem = z.string().trim().min(8).max(100);
const key = z.string().regex(/^[a-z][a-z0-9_]{1,40}$/);
const scope = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,79}$/).nullable().optional();
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const phone = z.string().regex(/^\+[1-9][0-9]{7,14}$/);
const privateKey = z.string().min(3).max(300).refine((v) => !/^(https?:|data:|\/)/i.test(v) && !v.includes(".."), "must be a private storage key");
export const CATEGORIES = ["attendance", "results", "report_cards", "fees", "health", "timetable", "homework", "communications", "transport", "emergency", "pickup"] as const;
const category = z.enum(CATEGORIES);
const relationship = z.enum(["father", "mother", "legal_guardian", "grandparent", "sibling", "relative", "foster", "step_parent", "other"]);

export const settingsSchema = z.object({
  default_categories: z.array(category).max(11), evidence_required_relationships: z.array(relationship).max(9), consent_relationships: z.array(relationship).max(9),
  dispute_access_mode: z.enum(["suspend", "keep"]), pickup_on_verify: z.boolean(), max_guardians_per_student: z.number().int().min(1).max(20), max_emergency_contacts: z.number().int().min(1).max(20),
  max_pickup_persons: z.number().int().min(1).max(20), pickup_max_validity_days: z.number().int().min(1).max(1830), ack_deadline_hours: z.number().int().min(1).max(720),
  consent_default_validity_days: z.number().int().min(1).max(1830), consent_renewal_notice_days: z.number().int().min(0).max(180), duplicate_min_score: z.number().int().min(30).max(100), access_log_allows: z.boolean(),
}).partial().strict();
export const adapterSchema = z.object({ status: z.enum(["unavailable", "available"]), contract_version: z.string().regex(/^v[0-9]{1,2}$/).default("v1"), note: z.string().max(300).nullable().optional() });
export const guardianSchema = z.object({ full_name: z.string().trim().min(2).max(120), phone: z.string().regex(/^\+91[6-9][0-9]{9}$/).nullable().optional(), email: z.string().email().max(254).nullable().optional(), occupation: z.string().trim().max(80).nullable().optional() });
export const bindSchema = z.object({ user_id: uuid, proof_note: z.string().trim().min(5).max(300) });
export const linkSchema = z.object({ student_id: uuid, guardian_id: uuid, relationship });
export const evidenceSchema = z.object({ kind: z.enum(["birth_certificate", "adoption_deed", "court_order", "guardianship_certificate", "affidavit", "government_id", "school_record", "other"]), document_ref: privateKey,
  sha256: z.string().regex(/^[0-9a-f]{64}$/), size_bytes: z.number().int().min(1).max(26214400).nullable().optional(), mime_type: z.enum(["application/pdf", "image/jpeg", "image/png"]).nullable().optional() });
export const reviewSchema = z.object({ decision: z.enum(["accepted", "rejected"]), note });
export const decisionSchema = z.object({ decision: z.enum(["approve", "reject"]), note });
export const reasonSchema = z.object({ reason: note });
export const designationSchema = z.object({ designation: z.enum(["primary", "secondary", "none"]), replace: z.boolean().default(false) });
export const accessSchema = z.object({ grants: z.array(z.object({ category, allowed: z.boolean(), valid_until: z.string().datetime({ offset: true }).nullable().optional() })).min(1).max(20), reason: note });
export const flagsSchema = z.object({ can_pickup: z.boolean().nullable().optional(), receives_alerts: z.boolean().nullable().optional(), can_consent: z.boolean().nullable().optional() });
export const custodySchema = z.object({ student_id: uuid, order_kind: z.enum(["court_order", "mediation_agreement", "school_policy", "police_directive", "other"]), order_ref: z.string().trim().min(3).max(120), issued_by: z.string().trim().min(2).max(160),
  effective_from: date, effective_to: date.nullable().optional(), document_ref: privateKey.nullable().optional(), summary: z.string().trim().min(5).max(1000), supersedes_id: uuid.nullable().optional() });
export const restrictionSchema = z.object({ guardian_id: uuid, kind: z.enum(["no_contact", "no_pickup", "supervised_pickup", "no_info_access", "no_portal", "category_block"]), categories: z.array(category).max(11).default([]),
  blocks_emergency: z.boolean().default(false), note: z.string().trim().min(3).max(500).nullable().optional() });
export const endDecisionSchema = z.object({ decision: z.enum(["approve", "reject"]) });
export const emergencySchema = z.object({ contact_id: uuid.nullable().optional(), full_name: z.string().trim().min(2).max(120), phone, relationship: z.string().trim().min(2).max(60), priority: z.number().int().min(1).max(9), guardian_id: uuid.nullable().optional(), notes: z.string().trim().max(300).nullable().optional() });
export const pickupSchema = z.object({ person_name: z.string().trim().min(2).max(120), phone, relationship: z.string().trim().min(2).max(60), id_proof_kind: z.enum(["aadhaar_last4", "driving_licence", "voter_id", "passport", "school_issued", "other"]),
  id_proof_hint: z.string().regex(/^[A-Za-z0-9]{2,8}$/).nullable().optional(), photo_ref: privateKey.nullable().optional(), valid_from: date.nullable().optional(), valid_to: date });
export const pickupDecisionSchema = z.object({ decision: z.enum(["approve", "reject"]) });
export const pickupCheckSchema = z.object({ pickup_id: uuid.nullable().optional(), guardian_id: uuid.nullable().optional(), id_verified: z.boolean() });
export const householdSchema = z.object({ name: z.string().trim().min(2).max(120) });
export const memberSchema = z.object({ student_id: uuid.nullable().optional(), guardian_id: uuid.nullable().optional() });
export const relationSchema = z.object({ student_b: uuid, kind: z.enum(["sibling", "half_sibling", "step_sibling", "twin", "cousin"]) });
export const caseSchema = z.object({ kind: z.enum(["relationship_dispute", "custody_dispute", "safeguarding_concern", "identity_conflict"]), student_id: uuid, guardian_id: uuid.nullable().optional(), link_id: uuid.nullable().optional(),
  severity: z.enum(["low", "medium", "high", "critical"]).default("medium"), summary: z.string().trim().min(10).max(2000), protective_hold: z.boolean().default(false) });
export const guardianPatchSchema = z.object({ full_name: z.string().trim().min(2).max(120).optional(), phone: z.string().regex(/^\+91[6-9][0-9]{9}$/).nullable().optional(), email: z.string().email().max(254).nullable().optional(),
  occupation: z.string().trim().min(2).max(80).nullable().optional(), expected_updated_at: z.string().datetime({ offset: true }).optional() }).strict().refine((v) => Object.keys(v).some((k) => k !== "expected_updated_at"), "nothing to change");
const pageNum = (max: number, def: number) => z.coerce.number().int().min(1).max(max).default(def);
export const guardianListQuery = z.object({ q: z.string().trim().max(80).optional(), status: z.enum(["active", "inactive", "merged", "all"]).default("active"), limit: pageNum(100, 25), offset: z.coerce.number().int().min(0).max(100000).default(0) });
export const caseNotesQuery = z.object({ kind: z.enum(["opened", "note", "escalated", "hold_changed", "resolved"]).optional(), limit: pageNum(200, 50), offset: z.coerce.number().int().min(0).max(100000).default(0) });
const stamp = z.string().datetime({ offset: true });
export const contactChangeSchema = z.object({ field: z.enum(["phone", "email"]), new_value: z.string().trim().min(5).max(254), reason: z.string().trim().min(5).max(300), expected_updated_at: stamp }).strict()
  .superRefine((v, c) => { if (v.field === "phone" && !/^\+91[6-9][0-9]{9}$/.test(v.new_value)) c.addIssue({ code: "custom", path: ["new_value"], message: "invalid phone" }); if (v.field === "email" && !z.string().email().safeParse(v.new_value).success) c.addIssue({ code: "custom", path: ["new_value"], message: "invalid email" }); });
export const contactDecisionSchema = z.object({ decision: z.enum(["approve", "reject"]), note: z.string().trim().min(3).max(300), expected_updated_at: stamp }).strict();
export const contactVerifySchema = z.object({ code: z.string().regex(/^[0-9]{6}$/) }).strict();
export const contactListQuery = z.object({ guardian_id: z.string().uuid().optional(), status: z.enum(["pending_approval", "awaiting_verification", "activated", "rejected", "cancelled", "expired"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(25), offset: z.coerce.number().int().min(0).max(100000).default(0) });
export const noteSchema = z.object({ note: z.string().trim().min(2).max(1000) });
export const holdSchema = z.object({ hold: z.boolean(), reason: note });
export const resolveSchema = z.object({ outcome: z.enum(["restore_link", "revoke_link", "no_change"]), resolution: z.string().trim().min(5).max(1000) });
export const handoffAckSchema = z.object({ external_ref: z.string().trim().min(3).max(120) });
export const authorizeSchema = z.object({ student_id: uuid, category, purpose: z.string().trim().min(3).max(200) });
export const prefsSchema = z.object({ channels: z.array(z.enum(["sms", "whatsapp", "email", "push", "in_app"])).min(1).max(5), language: z.string().regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/),
  quiet_start: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(), quiet_end: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(), category_optouts: z.array(category.exclude(["emergency"])).max(10).default([]) });
export const noticeDraftSchema = z.object({ purpose: key, title: z.string().trim().min(3).max(160), summary: z.string().trim().min(10).max(2000), text_sha256: z.string().regex(/^[0-9a-f]{64}$/), scope_kind: z.enum(["standing", "event"]).default("standing"), validity_days: z.number().int().min(1).max(1830).nullable().optional() });
export const consentRequestSchema = z.object({ student_id: uuid, guardian_id: uuid.nullable().optional(), purpose: key, scope_ref: scope, expires_in_days: z.number().int().min(1).max(180).default(14), idempotency_key: idem });
export const respondSchema = z.object({ decision: z.enum(["granted", "denied"]), client_hash: z.string().regex(/^[0-9a-f]{64}$/).nullable().optional() });
export const offlineConsentSchema = z.object({ student_id: uuid, guardian_id: uuid, purpose: key, scope_ref: scope, decision: z.enum(["granted", "denied"]), evidence_ref: privateKey, valid_days: z.number().int().min(1).max(1830).nullable().optional() });
export const revokeConsentSchema = z.object({ purpose: key, scope_ref: scope, reason: note });
export const noticeSchema = z.object({ guardian_id: uuid.nullable().optional(), template_key: z.string().regex(/^[a-z][a-z0-9_.]{2,60}$/), payload: z.record(z.string().regex(/^[a-z][a-z0-9_]{0,40}$/), z.union([z.string().max(300), z.number(), z.boolean()])).default({}),
  requires_ack: z.boolean().default(false), ack_hours: z.number().int().min(1).max(720).nullable().optional(), idempotency_key: idem });
export const claimSchema = z.object({ limit: z.number().int().min(1).max(100).default(20) });
export const completeSchema = z.object({ outcome: z.enum(["sent", "failed"]), provider_ref: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:/=-]{0,150}$/).nullable().optional(), error: z.string().max(300).nullable().optional() });
export const mergeSchema = z.object({ kind: z.enum(["guardian", "household"]), survivor_id: uuid, merged_id: uuid, reason: note });
export const insightQuery = z.object({ window_days: z.coerce.number().int().min(1).max(90).default(7), as_of: date.optional() });

/** Read-only listings: name -> [permission, table, columns]. */
const LISTS: Record<string, [Permission, string, string]> = {
  links: ["fam:read", "student_guardians", "id,tenant_id,student_id,guardian_id,relationship,verification_status,verified_via,verified_at,is_primary,is_secondary,access_state,can_pickup,receives_alerts,can_consent,version,created_at"],
  evidence: ["fam:evidence_review", "fam_relationship_evidence", "id,tenant_id,link_id,kind,sha256,size_bytes,mime_type,status,submitted_by,reviewed_by,reviewed_at,created_at"],
  grants: ["fam:read", "fam_access_grants", "*"], link_events: ["fam:read", "fam_link_events", "*"],
  custody_orders: ["fam:custody_manage", "fam_custody_orders", "*"], custody_restrictions: ["fam:custody_manage", "fam_custody_restrictions", "*"],
  households: ["fam:read", "fam_households", "*"], household_members: ["fam:read", "fam_household_members", "*"], student_relations: ["fam:read", "fam_student_relations", "*"],
  emergency_contacts: ["fam:emergency_write", "fam_emergency_contacts", "*"], pickup_persons: ["fam:pickup_manage", "fam_pickup_authorizations", "id,tenant_id,student_id,guardian_id,person_name,relationship,id_proof_kind,valid_from,valid_to,status,requested_by,decided_by,created_at"],
  consent_notices: ["fam:read", "fam_consent_notices", "*"], consent_requests: ["fam:consent_manage", "fam_consent_requests", "*"], consents: ["fam:consent_manage", "fam_consents", "id,tenant_id,student_id,guardian_id,purpose,scope_ref,notice_version,decision,method,valid_from,valid_until,receipt_hash,created_at"],
  consent_state: ["fam:consent_manage", "fam_consent_state", "*"], dispatches: ["fam:comms_manage", "fam_dispatches", "id,tenant_id,student_id,guardian_id,kind,category,template_key,status,ack_state,ack_deadline,acked_at,attempts,created_at"],
  duplicates: ["fam:duplicate_manage", "fam_duplicate_candidates", "*"], merges: ["fam:duplicate_manage", "fam_merge_requests", "*"], access_log: ["fam:access_manage", "fam_access_log", "*"], adapters: ["fam:adapter_manage", "fam_adapters", "*"],
};
export const LIST_KEYS = Object.keys(LISTS);

export function createFamilyService(db: FamilyDb) {
  const A = (a: FamilyActor) => ({ p_tenant_id: a.tenantId, p_actor_user_id: a.userId });
  const r = <T>(fn: string, args: Record<string, unknown>) => run(() => call<T>(db, fn, args));
  /** Campus boundary for staff (S13): a student or guardian outside the caller's campus scope answers exactly like one that does not exist.
   *  Parents and students are not subject to a staff campus scope here; their own access is decided by their guardian link in SQL. */
  const staff = (a: FamilyActor) => a.role !== "parent" && a.role !== "student";
  const inScope = async (a: FamilyActor, kind: "student" | "guardian", id: string) => {
    if (!staff(a)) return;
    const fn = kind === "student" ? "sis_student_in_scope_v1" : "sis_guardian_in_scope_v1";
    const ok = await run(() => call<boolean>(db, fn, { p_tenant_id: a.tenantId, p_actor_id: a.userId, [kind === "student" ? "p_student_id" : "p_guardian_id"]: uuid.parse(id) }));
    if (ok !== true) throw new ApiError(404, "not_found");
  };
  return {
    // ---- configuration and contract
    async getSettings(a: FamilyActor) { need(a, "fam:read"); const { data } = await db.from("fam_settings").select("config,version").eq("tenant_id", a.tenantId).maybeSingle(); return { config: data?.config ?? {}, version: data?.version ?? 0 }; },
    setSettings(a: FamilyActor, input: unknown) { need(a, "fam:settings_manage"); return r("set_fam_settings", { ...A(a), p_config: settingsSchema.parse(input) }); },
    setAdapter(a: FamilyActor, k: string, input: unknown) { need(a, "fam:adapter_manage"); const p = adapterSchema.parse(input); return r("set_fam_adapter", { ...A(a), p_key: k, p_status: p.status, p_contract_version: p.contract_version, p_note: p.note ?? null }); },
    contract(a: FamilyActor) { need(a, "fam:read"); return r("fam_contract_info", {}); },
    async list(a: FamilyActor, what: string, f: Record<string, string | undefined> = {}) {
      const def = LISTS[what]; if (!def) throw new ApiError(404, "not_found"); need(a, def[0]);
      const filters: Record<string, string> = {}; for (const k of ["status", "student_id", "guardian_id", "link_id", "purpose", "decision", "kind"]) if (f[k]) filters[k] = f[k]!;
      const res = await run(() => call<{ items: Record<string, unknown>[] }>(db, "fam_list_scoped_v1", { p_tenant_id: a.tenantId, p_actor_id: a.userId, p_what: what, p_filters: filters, p_limit: Math.min(Number(f.limit) || 100, 500) }));
      // the database returns whole rows inside the caller's campus scope; the columns each list is allowed to show are chosen here
      const cols = def[2] === "*" ? null : def[2].split(",");
      return { items: (res?.items ?? []).map((row) => (cols ? Object.fromEntries(cols.map((c) => [c, row[c]])) : row)) };
    },
    // ---- guardian identity and relationships
    createGuardian(a: FamilyActor, input: unknown) { need(a, "fam:guardian_manage"); const p = guardianSchema.parse(input); return r("create_fam_guardian", { ...A(a), p_full_name: p.full_name, p_phone: p.phone ?? null, p_email: p.email ?? null, p_occupation: p.occupation ?? null }); },
    listGuardians(a: FamilyActor, query: Record<string, string | undefined> = {}) { need(a, "fam:guardian_manage"); const f = guardianListQuery.parse(query); return r("list_fam_guardians", { ...A(a), p_q: f.q ?? null, p_status: f.status, p_limit: f.limit, p_offset: f.offset }); },
    async updateGuardian(a: FamilyActor, guardianId: string, input: unknown) { need(a, "fam:guardian_manage"); await inScope(a, "guardian", guardianId); const { expected_updated_at, ...patch } = guardianPatchSchema.parse(input); return r("update_fam_guardian", { ...A(a), p_guardian_id: uuid.parse(guardianId), p_patch: patch, p_expected_updated_at: expected_updated_at ?? null }); },
    // ---- maker-checker contact change (guardians with an active login). Principals request, decide and cancel; the guardian verifies the new contact; nothing here touches login, links, custody or verification.
    async requestContactChange(a: FamilyActor, guardianId: string, input: unknown) { need(a, "fam:link_revoke"); await inScope(a, "guardian", guardianId); const p = contactChangeSchema.parse(input); return r("request_fam_contact_change", { ...A(a), p_guardian_id: uuid.parse(guardianId), p_field: p.field, p_new_value: p.new_value, p_reason: p.reason, p_expected_updated_at: p.expected_updated_at }); },
    decideContactChange(a: FamilyActor, id: string, input: unknown) { need(a, "fam:link_revoke"); const p = contactDecisionSchema.parse(input); return r("decide_fam_contact_change", { ...A(a), p_change_id: uuid.parse(id), p_decision: p.decision, p_note: p.note, p_expected_updated_at: p.expected_updated_at }); },
    verifyContactChange(a: FamilyActor, id: string, input: unknown) { need(a, "fam:own"); return r("verify_fam_contact_change", { ...A(a), p_change_id: uuid.parse(id), p_code: contactVerifySchema.parse(input).code }); },
    cancelContactChange(a: FamilyActor, id: string, input: unknown) { need(a, "fam:link_revoke"); return r("cancel_fam_contact_change", { ...A(a), p_change_id: uuid.parse(id), p_reason: reasonSchema.parse(input).reason }); },
    listContactChanges(a: FamilyActor, query: Record<string, string | undefined> = {}) { need(a, "fam:link_revoke"); const f = contactListQuery.parse(query); return r("list_fam_contact_changes", { ...A(a), p_guardian_id: f.guardian_id ?? null, p_status: f.status ?? null, p_limit: f.limit, p_offset: f.offset }); },
    getContactChange(a: FamilyActor, id: string) { need(a, "fam:own"); return r("get_fam_contact_change", { ...A(a), p_change_id: uuid.parse(id) }); },
    claimContactOutbox(a: FamilyActor, input: unknown) { need(a, "fam:adapter_manage"); return r("claim_fam_contact_outbox", { p_tenant_id: a.tenantId, p_limit: claimSchema.parse(input ?? {}).limit }); },
    completeContactOutbox(a: FamilyActor, id: string, input: unknown) { need(a, "fam:adapter_manage"); const p = completeSchema.parse(input); return r("complete_fam_contact_outbox", { p_tenant_id: a.tenantId, p_outbox_id: uuid.parse(id), p_outcome: p.outcome, p_provider_ref: p.provider_ref ?? null, p_error: p.error ?? null }); },
    async bindUser(a: FamilyActor, guardianId: string, input: unknown) { need(a, "fam:link_revoke"); await inScope(a, "guardian", guardianId); const p = bindSchema.parse(input); return r("bind_guardian_user", { ...A(a), p_guardian_id: guardianId, p_user_id: p.user_id, p_proof_note: p.proof_note }); },
    async requestLink(a: FamilyActor, input: unknown) { need(a, "fam:link_request"); const p = linkSchema.parse(input); await inScope(a, "student", p.student_id); return r("request_guardian_link", { ...A(a), p_student_id: p.student_id, p_guardian_id: p.guardian_id, p_relationship: p.relationship }); },
    addEvidence(a: FamilyActor, linkId: string, input: unknown) { need(a, "fam:link_request"); const p = evidenceSchema.parse(input); return r("add_relationship_evidence", { ...A(a), p_link_id: linkId, p_kind: p.kind, p_document_ref: p.document_ref, p_sha256: p.sha256, p_size_bytes: p.size_bytes ?? null, p_mime_type: p.mime_type ?? null }); },
    reviewEvidence(a: FamilyActor, id: string, input: unknown) { need(a, "fam:evidence_review"); const p = reviewSchema.parse(input); return r("review_relationship_evidence", { ...A(a), p_evidence_id: id, p_decision: p.decision, p_note: p.note }); },
    decideLink(a: FamilyActor, id: string, input: unknown) { need(a, "fam:link_manage"); const p = decisionSchema.parse(input); return r("decide_guardian_link", { ...A(a), p_link_id: id, p_decision: p.decision, p_note: p.note }); },
    revokeLink(a: FamilyActor, id: string, input: unknown) { need(a, "fam:link_revoke"); return r("revoke_guardian_link", { ...A(a), p_link_id: id, p_reason: reasonSchema.parse(input).reason }); },
    suspendLink(a: FamilyActor, id: string, input: unknown) { need(a, "fam:link_revoke"); return r("suspend_guardian_link", { ...A(a), p_link_id: id, p_reason: reasonSchema.parse(input).reason }); },
    restoreLink(a: FamilyActor, id: string, input: unknown) { need(a, "fam:link_revoke"); return r("restore_guardian_link", { ...A(a), p_link_id: id, p_reason: reasonSchema.parse(input).reason }); },
    setDesignation(a: FamilyActor, id: string, input: unknown) { need(a, "fam:link_manage"); const p = designationSchema.parse(input); return r("set_guardian_designation", { ...A(a), p_link_id: id, p_designation: p.designation, p_replace: p.replace }); },
    setAccess(a: FamilyActor, id: string, input: unknown) { need(a, "fam:access_manage"); const p = accessSchema.parse(input); return r("set_guardian_access", { ...A(a), p_link_id: id, p_grants: p.grants.map((g) => ({ ...g, valid_until: g.valid_until ?? null })), p_reason: p.reason }); },
    setFlags(a: FamilyActor, id: string, input: unknown) { need(a, "fam:access_manage"); const p = flagsSchema.parse(input); return r("set_guardian_link_flags", { ...A(a), p_link_id: id, p_can_pickup: p.can_pickup ?? null, p_receives_alerts: p.receives_alerts ?? null, p_can_consent: p.can_consent ?? null }); },
    // ---- custody
    async createCustodyOrder(a: FamilyActor, input: unknown) { need(a, "fam:custody_manage"); const p = custodySchema.parse(input); await inScope(a, "student", p.student_id); return r("create_fam_custody_order", { ...A(a), p_student_id: p.student_id, p_order_kind: p.order_kind, p_order_ref: p.order_ref, p_issued_by: p.issued_by, p_effective_from: p.effective_from, p_effective_to: p.effective_to ?? null, p_document_ref: p.document_ref ?? null, p_summary: p.summary, p_supersedes_id: p.supersedes_id ?? null }); },
    addRestriction(a: FamilyActor, id: string, input: unknown) { need(a, "fam:custody_manage"); const p = restrictionSchema.parse(input); return r("add_fam_restriction", { ...A(a), p_order_id: id, p_guardian_id: p.guardian_id, p_kind: p.kind, p_categories: p.categories, p_blocks_emergency: p.blocks_emergency, p_note: p.note ?? null }); },
    activateCustodyOrder(a: FamilyActor, id: string) { need(a, "fam:custody_manage"); return r("activate_fam_custody_order", { ...A(a), p_order_id: id }); },
    cancelCustodyOrder(a: FamilyActor, id: string) { need(a, "fam:custody_manage"); return r("cancel_fam_custody_order", { ...A(a), p_order_id: id }); },
    requestEndCustodyOrder(a: FamilyActor, id: string, input: unknown) { need(a, "fam:custody_manage"); return r("request_end_fam_custody_order", { ...A(a), p_order_id: id, p_reason: reasonSchema.parse(input).reason }); },
    decideEndCustodyOrder(a: FamilyActor, id: string, input: unknown) { need(a, "fam:custody_manage"); return r("decide_end_fam_custody_order", { ...A(a), p_order_id: id, p_decision: endDecisionSchema.parse(input).decision }); },
    expireCustodyOrders(a: FamilyActor) { need(a, "fam:custody_manage"); return r("expire_fam_custody_orders", A(a)); },
    // ---- emergency contacts and pickup
    async saveEmergencyContact(a: FamilyActor, studentId: string, input: unknown) { need(a, "fam:emergency_write"); await inScope(a, "student", studentId); const p = emergencySchema.parse(input); return r("save_fam_emergency_contact", { ...A(a), p_student_id: studentId, p_contact_id: p.contact_id ?? null, p_full_name: p.full_name, p_phone: p.phone, p_relationship: p.relationship, p_priority: p.priority, p_guardian_id: p.guardian_id ?? null, p_notes: p.notes ?? null }); },
    removeEmergencyContact(a: FamilyActor, id: string) { need(a, "fam:emergency_write"); return r("remove_fam_emergency_contact", { ...A(a), p_contact_id: id }); },
    async requestPickupPerson(a: FamilyActor, studentId: string, input: unknown) { need(a, "fam:pickup_request"); await inScope(a, "student", studentId); const p = pickupSchema.parse(input); return r("request_fam_pickup_person", { ...A(a), p_student_id: studentId, p_person_name: p.person_name, p_phone: p.phone, p_relationship: p.relationship, p_id_proof_kind: p.id_proof_kind, p_id_proof_hint: p.id_proof_hint ?? null, p_photo_ref: p.photo_ref ?? null, p_valid_from: p.valid_from ?? null, p_valid_to: p.valid_to }); },
    decidePickupPerson(a: FamilyActor, id: string, input: unknown) { need(a, "fam:pickup_manage"); return r("decide_fam_pickup_person", { ...A(a), p_pickup_id: id, p_decision: pickupDecisionSchema.parse(input).decision }); },
    revokePickupPerson(a: FamilyActor, id: string, input: unknown) { need(a, "fam:pickup_request"); return r("revoke_fam_pickup_person", { ...A(a), p_pickup_id: id, p_reason: reasonSchema.parse(input).reason }); },
    async checkPickup(a: FamilyActor, studentId: string, input: unknown) { need(a, "fam:pickup_manage"); await inScope(a, "student", studentId); const p = pickupCheckSchema.parse(input); return r("check_fam_pickup", { ...A(a), p_student_id: studentId, p_pickup_id: p.pickup_id ?? null, p_guardian_id: p.guardian_id ?? null, p_id_verified: p.id_verified }); },
    // ---- households and student relations
    createHousehold(a: FamilyActor, input: unknown) { need(a, "fam:household_manage"); return r("create_fam_household", { ...A(a), p_name: householdSchema.parse(input).name }); },
    async addHouseholdMember(a: FamilyActor, id: string, input: unknown) { need(a, "fam:household_manage"); const p = memberSchema.parse(input); if (p.student_id) await inScope(a, "student", p.student_id); if (p.guardian_id) await inScope(a, "guardian", p.guardian_id); return r("add_fam_household_member", { ...A(a), p_household_id: id, p_student_id: p.student_id ?? null, p_guardian_id: p.guardian_id ?? null }); },
    removeHouseholdMember(a: FamilyActor, id: string) { need(a, "fam:household_manage"); return r("remove_fam_household_member", { ...A(a), p_member_id: id }); },
    async buildHousehold(a: FamilyActor, studentId: string) { need(a, "fam:household_manage"); await inScope(a, "student", studentId); return r("build_fam_household", { ...A(a), p_student_id: studentId }); },
    async setStudentRelation(a: FamilyActor, studentId: string, input: unknown) { need(a, "fam:household_manage"); await inScope(a, "student", studentId); const p = relationSchema.parse(input); return r("set_fam_student_relation", { ...A(a), p_student_a: studentId, p_student_b: p.student_b, p_kind: p.kind }); },
    async removeStudentRelation(a: FamilyActor, studentId: string, other: string) { need(a, "fam:household_manage"); await inScope(a, "student", studentId); return r("remove_fam_student_relation", { ...A(a), p_student_a: studentId, p_student_b: other }); },
    // ---- disputes and safeguarding
    async openCase(a: FamilyActor, input: unknown) { need(a, "fam:link_manage"); const p = caseSchema.parse(input); await inScope(a, "student", p.student_id); return r("open_fam_case", { ...A(a), p_kind: p.kind, p_student_id: p.student_id, p_guardian_id: p.guardian_id ?? null, p_link_id: p.link_id ?? null, p_severity: p.severity, p_summary: p.summary, p_protective_hold: p.protective_hold }); },
    listCases(a: FamilyActor, status?: string, limit = 50) { need(a, "fam:case_manage"); return r("list_fam_cases", { ...A(a), p_status: status ?? null, p_limit: limit }); },
    listCaseNotes(a: FamilyActor, caseId: string, query: Record<string, string | undefined> = {}) { need(a, "fam:case_manage"); const f = caseNotesQuery.parse(query); return r("list_fam_case_notes", { ...A(a), p_case_id: uuid.parse(caseId), p_kind: f.kind ?? null, p_limit: f.limit, p_offset: f.offset }); },
    addCaseNote(a: FamilyActor, id: string, input: unknown) { need(a, "fam:case_manage"); return r("add_fam_case_note", { ...A(a), p_case_id: id, p_note: noteSchema.parse(input).note }); },
    setCaseHold(a: FamilyActor, id: string, input: unknown) { need(a, "fam:case_manage"); const p = holdSchema.parse(input); return r("set_fam_case_hold", { ...A(a), p_case_id: id, p_hold: p.hold, p_reason: p.reason }); },
    escalateCase(a: FamilyActor, id: string, input: unknown) { need(a, "fam:case_manage"); return r("escalate_fam_case", { ...A(a), p_case_id: id, p_note: noteSchema.parse(input).note }); },
    resolveCase(a: FamilyActor, id: string, input: unknown) { need(a, "fam:case_manage"); const p = resolveSchema.parse(input); return r("resolve_fam_case", { ...A(a), p_case_id: id, p_outcome: p.outcome, p_resolution: p.resolution }); },
    claimSafeguardingHandoffs(a: FamilyActor, input: unknown) { need(a, "fam:adapter_manage"); return r("claim_fam_safeguarding_handoffs", { p_tenant_id: a.tenantId, p_limit: claimSchema.parse(input ?? {}).limit }); },
    ackSafeguardingHandoff(a: FamilyActor, id: string, input: unknown) { need(a, "fam:adapter_manage"); return r("ack_fam_safeguarding_handoff", { p_tenant_id: a.tenantId, p_case_id: id, p_external_ref: handoffAckSchema.parse(input).external_ref }); },
    // ---- guardian access contract and the parent portal
    authorize(a: FamilyActor, input: unknown) { need(a, "fam:own"); const p = authorizeSchema.parse(input); return r("authorize_guardian_access", { ...A(a), p_student_id: p.student_id, p_category: p.category, p_purpose: p.purpose }); },
    myChildren(a: FamilyActor) { need(a, "fam:own"); return r("list_guardian_children", A(a)); },
    myItems(a: FamilyActor, what: string, studentId?: string, limit = 50) { need(a, "fam:own"); return r("list_my_family_items", { ...A(a), p_what: what, p_student_id: studentId ?? null, p_limit: limit }); },
    async relationships(a: FamilyActor, studentId: string) { need(a, "fam:read"); await inScope(a, "student", studentId); return r("get_student_relationships", { p_tenant_id: a.tenantId, p_student_id: studentId }); },
    async contactPlan(a: FamilyActor, studentId: string, cat: string) { need(a, "fam:read"); await inScope(a, "student", studentId); return r("guardian_contact_plan", { p_tenant_id: a.tenantId, p_student_id: studentId, p_category: category.parse(cat) }); },
    async getPrefs(a: FamilyActor, guardianId: string) { need(a, "fam:comm_prefs"); await inScope(a, "guardian", guardianId); return r("get_fam_comm_prefs", { ...A(a), p_guardian_id: uuid.parse(guardianId) }); },
    async setPrefs(a: FamilyActor, guardianId: string, input: unknown) { need(a, "fam:comm_prefs"); await inScope(a, "guardian", guardianId); const p = prefsSchema.parse(input); return r("set_fam_comm_prefs", { ...A(a), p_guardian_id: guardianId, p_channels: p.channels, p_language: p.language, p_quiet_start: p.quiet_start ?? null, p_quiet_end: p.quiet_end ?? null, p_category_optouts: p.category_optouts }); },
    // ---- consent
    createNotice(a: FamilyActor, input: unknown) { need(a, "fam:consent_manage"); const p = noticeDraftSchema.parse(input); return r("create_fam_consent_notice", { ...A(a), p_purpose: p.purpose, p_title: p.title, p_summary: p.summary, p_text_sha256: p.text_sha256, p_scope_kind: p.scope_kind, p_validity_days: p.validity_days ?? null }); },
    publishNotice(a: FamilyActor, id: string) { need(a, "fam:notice_publish"); return r("publish_fam_consent_notice", { ...A(a), p_notice_id: id }); },
    async requestConsent(a: FamilyActor, input: unknown) { need(a, "fam:consent_request"); const p = consentRequestSchema.parse(input); await inScope(a, "student", p.student_id); return r("request_fam_consent", { ...A(a), p_student_id: p.student_id, p_guardian_id: p.guardian_id ?? null, p_purpose: p.purpose, p_scope_ref: p.scope_ref ?? null, p_expires_in_days: p.expires_in_days, p_idempotency_key: p.idempotency_key }); },
    respondConsent(a: FamilyActor, id: string, input: unknown) { need(a, "fam:own"); const p = respondSchema.parse(input); return r("respond_fam_consent", { ...A(a), p_request_id: id, p_decision: p.decision, p_client_hash: p.client_hash ?? null }); },
    async recordOfflineConsent(a: FamilyActor, input: unknown) { need(a, "fam:consent_manage"); const p = offlineConsentSchema.parse(input); await inScope(a, "student", p.student_id); return r("record_fam_consent_offline", { ...A(a), p_student_id: p.student_id, p_guardian_id: p.guardian_id, p_purpose: p.purpose, p_scope_ref: p.scope_ref ?? null, p_decision: p.decision, p_evidence_ref: p.evidence_ref, p_valid_days: p.valid_days ?? null }); },
    async revokeConsent(a: FamilyActor, studentId: string, input: unknown) { need(a, "fam:consent_revoke"); await inScope(a, "student", studentId); const p = revokeConsentSchema.parse(input); return r("revoke_fam_consent", { ...A(a), p_student_id: studentId, p_purpose: p.purpose, p_scope_ref: p.scope_ref ?? null, p_reason: p.reason }); },
    async checkConsent(a: FamilyActor, studentId: string, purpose: string, scopeRef?: string) { need(a, "fam:read"); await inScope(a, "student", studentId); return r("check_fam_consent", { p_tenant_id: a.tenantId, p_student_id: studentId, p_purpose: key.parse(purpose), p_scope_ref: scopeRef ?? null }); },
    async consentChain(a: FamilyActor, studentId: string) { need(a, "fam:consent_manage"); await inScope(a, "student", studentId); return r("verify_fam_consent_chain", { p_tenant_id: a.tenantId, p_student_id: studentId }); },
    maintenance(a: FamilyActor) { need(a, "fam:consent_manage"); return r("run_fam_maintenance", A(a)); },
    // ---- notifications (Module 18 hand-off)
    async sendNotice(a: FamilyActor, studentId: string, input: unknown) { need(a, "fam:comms_manage"); await inScope(a, "student", studentId); const p = noticeSchema.parse(input); return r("send_fam_notice", { ...A(a), p_student_id: studentId, p_guardian_id: p.guardian_id ?? null, p_template_key: p.template_key, p_payload: p.payload, p_requires_ack: p.requires_ack, p_ack_hours: p.ack_hours ?? null, p_idempotency_key: p.idempotency_key }); },
    claimDispatches(a: FamilyActor, input: unknown) { need(a, "fam:adapter_manage"); return r("claim_fam_dispatches", { p_tenant_id: a.tenantId, p_limit: claimSchema.parse(input ?? {}).limit }); },
    completeDispatch(a: FamilyActor, id: string, input: unknown) { need(a, "fam:adapter_manage"); const p = completeSchema.parse(input); return r("complete_fam_dispatch", { p_tenant_id: a.tenantId, p_dispatch_id: id, p_outcome: p.outcome, p_provider_ref: p.provider_ref ?? null, p_error: p.error ?? null }); },
    acknowledgeDispatch(a: FamilyActor, id: string) { need(a, "fam:own"); return r("acknowledge_fam_dispatch", { ...A(a), p_dispatch_id: id }); },
    // ---- duplicates
    scanDuplicates(a: FamilyActor) { need(a, "fam:duplicate_manage"); return r("scan_fam_duplicates", A(a)); },
    dismissDuplicate(a: FamilyActor, id: string) { need(a, "fam:duplicate_manage"); return r("dismiss_fam_duplicate", { ...A(a), p_candidate_id: id }); },
    requestMerge(a: FamilyActor, input: unknown) { need(a, "fam:duplicate_manage"); const p = mergeSchema.parse(input); return r("request_fam_merge", { ...A(a), p_kind: p.kind, p_survivor_id: p.survivor_id, p_merged_id: p.merged_id, p_reason: p.reason }); },
    decideMerge(a: FamilyActor, id: string, input: unknown) { need(a, "fam:merge_approve"); return r("decide_fam_merge", { ...A(a), p_merge_id: id, p_decision: endDecisionSchema.parse(input).decision }); },
    // ---- reports and intelligence
    report(a: FamilyActor, windowDays?: number) { need(a, "fam:reports_read"); return r("fam_family_report", { ...A(a), p_consent_window_days: windowDays ?? 30 }); },
    /** Deterministic insights: evidence, confidence, freshness and coverage on every item; nothing is written and nothing is applied. */
    async insights(a: FamilyActor, query: unknown, now: Date = new Date()) {
      need(a, "fam:insights_read"); const q = insightQuery.parse(query ?? {});
      const feed = await r<Record<string, unknown>>("fam_intel_feed", { ...A(a), p_as_of: q.as_of ?? istToday(now.getTime()), p_window_days: q.window_days });
      return evaluateFamilyInsights(feed, now);
    },
    async publishInsights(a: FamilyActor, query: unknown, now: Date = new Date()) {
      need(a, "fam:insights_read"); const run_ = await this.insights(a, query, now);
      const res = await r<{ status: string }>("publish_fam_insights", { ...A(a), p_as_of: run_.as_of, p_summary: summariseRun(run_) });
      return { ...res, summary: summariseRun(run_) };
    },
  };
}
export type FamilyService = ReturnType<typeof createFamilyService>;
