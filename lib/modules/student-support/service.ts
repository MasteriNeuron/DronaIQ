import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 34 over the database functions. The database decides who may act: a duty the school gave the person (not a teaching, administrative or principal role),
 * their campus, whether they are on this student's team or hold this case, separation of duties on plan and accommodation approval, and that the person a concern is
 * about never reads it. This layer validates request shapes, takes the school and the person from the session, and turns a refused decision into HTTP 403.
 * It stores nothing, sends nothing, calls no provider, and logs no case or student content. There is no diagnosis anywhere in this module.
 */
export interface SupportActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
/** A refused decision, or a case the caller may not read, is the same plain 403: nothing says whether the case exists. */
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", "not permitted"); return r; };
const n = <T>(v: T | undefined): T | null => (v === undefined ? null : v);
const without = <T extends J>(o: T, ...keys: string[]): J => { const c: J = { ...o }; for (const k of keys) delete c[k]; return c; };

export function createStudentSupportService(db: Rpc) {
  const a = (x: SupportActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rd = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const ad = async (fn: string, args: Record<string, unknown>) => allowed(await rd(fn, args));

  return {
    // duties and options
    duties: (x: SupportActor) => rd("sp_duty_list_v1", a(x)),
    myDuties: (x: SupportActor) => rd("sp_my_duties_v1", a(x)),
    assignDuty: (x: SupportActor, b: unknown) => { const v = parse(s.dutyAssign, b); return ad("sp_duty_assign_v1", { ...a(x), p_user_id: v.user_id, p_role: v.role, p_campus_id: n(v.campus_id) }); },
    endDuty: (x: SupportActor, id: string) => rd("sp_duty_end_v1", { ...a(x), p_duty_id: id }),
    options: (x: SupportActor, q: unknown) => rd("sp_options_v1", { ...a(x), p_kind: parse(s.optionsQuery, q).kind }),
    saveOption: (x: SupportActor, b: unknown) => rd("sp_option_save_v1", { ...a(x), p: parse(s.optionSave, b) }),

    // support profiles
    profiles: (x: SupportActor, q: unknown) => rd("sup_profiles_v1", { ...a(x), p: parse(s.profilesQuery, q) }),
    createProfile: (x: SupportActor, b: unknown) => rd("sup_profile_save_v1", { ...a(x), p: parse(s.profileCreate, b) }),
    profile: (x: SupportActor, id: string) => rd("sup_profile_get_v1", { ...a(x), p_profile_id: id }),
    updateProfile: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.profileUpdate, b); return rd("sup_profile_save_v1", { ...a(x), p: { ...without(v, "expected_version"), id }, p_expected_version: n(v.expected_version) }); },
    setProfileStatus: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.profileStatus, b); return rd("sup_profile_status_v1", { ...a(x), p_profile_id: id, p_status: v.status, p_reason: n(v.reason) }); },
    setParticipant: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.participantSet, b); return rd("sup_participant_set_v1", { ...a(x), p_profile_id: id, p_user_id: v.user_id, p_role: v.role, p_remove: v.remove ?? false }); },

    // plans
    plans: (x: SupportActor, profileId: string) => rd("sup_plans_v1", { ...a(x), p_profile_id: profileId }),
    createPlan: (x: SupportActor, profileId: string, b: unknown) => rd("sup_plan_create_v1", { ...a(x), p_profile_id: profileId, p: parse(s.planCreate, b) }),
    plan: (x: SupportActor, id: string) => rd("sup_plan_get_v1", { ...a(x), p_plan_id: id }),
    saveItem: (x: SupportActor, id: string, b: unknown) => rd("sup_plan_item_save_v1", { ...a(x), p_plan_id: id, p: parse(s.planItemSave, b) }),
    submitPlan: (x: SupportActor, id: string) => rd("sup_plan_submit_v1", { ...a(x), p_plan_id: id }),
    decidePlan: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.decide, b); return ad("sup_plan_decide_v1", { ...a(x), p_plan_id: id, p_approve: v.approve, p_note: n(v.note) }); },
    archivePlan: (x: SupportActor, id: string, b: unknown) => rd("sup_plan_archive_v1", { ...a(x), p_plan_id: id, p_reason: parse(s.archive, b).reason }),
    addProgress: (x: SupportActor, id: string, b: unknown) => rd("sup_progress_add_v1", { ...a(x), p_plan_id: id, p: parse(s.progressAdd, b) }),

    // accommodations
    accommodations: (x: SupportActor, profileId: string) => rd("sup_accommodations_v1", { ...a(x), p_profile_id: profileId }),
    requestAccommodation: (x: SupportActor, profileId: string, b: unknown) => rd("sup_accommodation_request_v1", { ...a(x), p_profile_id: profileId, p: parse(s.accommodationRequest, b) }),
    decideAccommodation: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.decide, b); return ad("sup_accommodation_decide_v1", { ...a(x), p_accommodation_id: id, p_approve: v.approve, p_note: n(v.note) }); },
    withdrawAccommodation: (x: SupportActor, id: string, b: unknown) => rd("sup_accommodation_withdraw_v1", { ...a(x), p_accommodation_id: id, p_reason: parse(s.withdraw, b).reason }),

    // meetings and consent
    meetings: (x: SupportActor, profileId: string) => rd("sup_meetings_v1", { ...a(x), p_profile_id: profileId }),
    saveMeeting: (x: SupportActor, profileId: string, b: unknown) => rd("sup_meeting_save_v1", { ...a(x), p_profile_id: profileId, p: parse(s.meetingSave, b) }),
    consents: (x: SupportActor, profileId: string) => rd("sup_consents_v1", { ...a(x), p_profile_id: profileId }),
    recordConsent: (x: SupportActor, profileId: string, b: unknown) => { const v = parse(s.consentRecord, b); return rd("sup_consent_record_v1", { ...a(x), p_profile_id: profileId, p_guardian_id: v.guardian_id, p_purpose: v.purpose, p_granted: v.granted, p_note: v.note }); },
    guardianView: (x: SupportActor, studentId: string) => rd("sup_guardian_view_v1", { ...a(x), p_student_id: studentId }),
    guardianConsent: (x: SupportActor, studentId: string, b: unknown) => { const v = parse(s.guardianConsent, b); return rd("sup_guardian_consent_v1", { ...a(x), p_student_id: studentId, p_purpose: v.purpose, p_granted: v.granted, p_note: n(v.note) }); },

    // referrals and tasks
    referrals: (x: SupportActor, q: unknown) => rd("sup_referrals_v1", { ...a(x), p: parse(s.referralsQuery, q) }),
    createReferral: (x: SupportActor, b: unknown) => rd("sup_referral_create_v1", { ...a(x), p: parse(s.referralCreate, b) }),
    decideReferral: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.referralDecide, b); return ad("sup_referral_decide_v1", { ...a(x), p_referral_id: id, p_accept: v.accept, p_assign_to: n(v.assign_to), p_note: n(v.note) }); },
    completeReferral: (x: SupportActor, id: string, b: unknown) => rd("sup_referral_complete_v1", { ...a(x), p_referral_id: id, p_handover_note: n(parse(s.referralComplete, b).handover_note) }),
    withdrawReferral: (x: SupportActor, id: string) => rd("sup_referral_withdraw_v1", { ...a(x), p_referral_id: id }),
    tasks: (x: SupportActor) => rd("sup_tasks_v1", a(x)),
    saveTask: (x: SupportActor, b: unknown) => rd("sup_task_save_v1", { ...a(x), p: parse(s.taskSave, b) }),

    // documents
    supportDocuments: (x: SupportActor, q: unknown) => { const v = parse(s.supportDocQuery, q); return rd("sup_documents_v1", { ...a(x), p_ref_type: v.ref_type, p_ref_id: v.ref_id }); },
    linkSupportDocument: (x: SupportActor, b: unknown) => { const v = parse(s.supportDocLink, b); return rd("sup_document_link_v1", { ...a(x), p_ref_type: v.ref_type, p_ref_id: v.ref_id, p_document_id: v.document_id, p_kind: v.kind }); },
    unlinkSupportDocument: (x: SupportActor, id: string) => rd("sup_document_unlink_v1", { ...a(x), p_link_id: id }),

    // reports and audit (aggregates and access history only; never narrative)
    supportReport: (x: SupportActor, q: unknown) => rd("sup_report_v1", { ...a(x), p_campus_id: n(parse(s.reportQuery, q).campus_id) }),
    supportAudit: (x: SupportActor, q: unknown) => rd("sp_audit_v1", { ...a(x), p: parse(s.auditQuery, q) }),

    // ---- safeguarding ----
    submitConcern: (x: SupportActor, b: unknown) => rd("sg_concern_submit_v1", { ...a(x), p: parse(s.concernSubmit, b) }),
    cases: (x: SupportActor, q: unknown) => rd("sg_cases_v1", { ...a(x), p: parse(s.casesQuery, q) }),
    getCase: (x: SupportActor, id: string) => ad("sg_case_get_v1", { ...a(x), p_case_id: id }),
    triage: (x: SupportActor, id: string, b: unknown) => rd("sg_case_triage_v1", { ...a(x), p_case_id: id, p: parse(s.triage, b) }),
    assign: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.assign, b); return ad("sg_case_assign_v1", { ...a(x), p_case_id: id, p_lead_user_id: v.lead_user_id, p_reason_code: v.reason_code ?? "lead_assigned", p_note: n(v.note) }); },
    escalate: (x: SupportActor, id: string, b: unknown) => rd("sg_case_escalate_v1", { ...a(x), p_case_id: id, p: parse(s.escalate, b) }),
    closeCase: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.closeCase, b); return ad("sg_case_close_v1", { ...a(x), p_case_id: id, p_reason_code: v.reason_code, p_note: v.note }); },
    reopenCase: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.reopenCase, b); return rd("sg_case_reopen_v1", { ...a(x), p_case_id: id, p_reason_code: v.reason_code, p_note: v.note }); },
    addEntry: (x: SupportActor, id: string, b: unknown) => rd("sg_entry_add_v1", { ...a(x), p_case_id: id, p: parse(s.entryAdd, b) }),
    correctEntry: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.entryCorrect, b); return rd("sg_entry_correct_v1", { ...a(x), p_case_id: id, p_entry_id: v.entry_id, p_body: v.body }); },
    saveAction: (x: SupportActor, id: string, b: unknown) => rd("sg_action_save_v1", { ...a(x), p_case_id: id, p: parse(s.actionSave, b) }),
    grantAccess: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.accessGrant, b); return ad("sg_access_grant_v1", { ...a(x), p_case_id: id, p_user_id: v.user_id, p_role: v.role, p_expires_at: n(v.expires_at), p_note: n(v.note) }); },
    endAccess: (x: SupportActor, id: string, accessId: string) => rd("sg_access_end_v1", { ...a(x), p_case_id: id, p_access_id: accessId }),
    acknowledge: (x: SupportActor, id: string) => rd("sg_ack_v1", { ...a(x), p_case_id: id }),
    caseDocuments: (x: SupportActor, id: string) => rd("sg_documents_v1", { ...a(x), p_case_id: id }),
    linkCaseDocument: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.caseDocLink, b); return rd("sg_document_link_v1", { ...a(x), p_case_id: id, p_document_id: v.document_id, p_kind: v.kind }); },
    unlinkCaseDocument: (x: SupportActor, id: string, linkId: string) => rd("sg_document_unlink_v1", { ...a(x), p_case_id: id, p_link_id: linkId }),
    requestBreakGlass: (x: SupportActor, id: string, b: unknown) => { const v = parse(s.breakGlass, b); return rd("sg_breakglass_request_v1", { ...a(x), p_case_id: id, p_reason: v.reason, p_hours: v.hours, p_idempotency_key: v.idempotency_key }); },
    pendingBreakGlass: (x: SupportActor) => rd("sg_breakglass_pending_v1", a(x)),
    reviewBreakGlass: (x: SupportActor, id: string, b: unknown) => ad("sg_breakglass_review_v1", { ...a(x), p_breakglass_id: id, p_note: parse(s.breakGlassReview, b).note }),
    safeguardingReport: (x: SupportActor, q: unknown) => rd("sg_report_v1", { ...a(x), p_campus_id: n(parse(s.reportQuery, q).campus_id) }),
    safeguardingAudit: (x: SupportActor, q: unknown) => rd("sg_audit_v1", { ...a(x), p: parse(s.auditQuery, q) }),

    sweep: () => rd("sp_sweep_v1", {}),
  };
}
export type StudentSupportService = ReturnType<typeof createStudentSupportService>;
