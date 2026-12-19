import { call, type Rpc } from "@/lib/db/rpc";
import type { Actor } from "../academics/service";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";
import { hashApplicantToken, newApplicantToken } from "./token";
import type { AdmissionsPorts } from "./ports";
import { failClosedPorts } from "./ports";

type J = Record<string, unknown>;
const T = (a: Actor) => ({ p_tenant: a.tenantId, p_actor: a.userId });

/**
 * Staff and family operations of the admissions pipeline. Every rule that matters (who may act, maker-checker, seats, fees, idempotency)
 * is enforced by the database functions; this layer validates input, talks to the ports and never decides eligibility itself.
 */
export function createAdmissionsCrmService(db: Rpc, ports: AdmissionsPorts = failClosedPorts()) {
  return {
    // ---- enquiries
    leadCreate: (a: Actor, idem: string, input: unknown) => call<J>(db, "admission_lead_create", { ...T(a), p_idem: idem, p_data: s.leadCreate.parse(input) }),
    leadList: (tenantId: string, filters: unknown, page: { limit: number; offset: number }) => call<J>(db, "admission_lead_list", { p_tenant: tenantId, p_filters: s.leadFilters.parse(filters ?? {}), p_limit: page.limit, p_offset: page.offset }),
    leadGet: async (tenantId: string, id: string) => { const r = await call<J | null>(db, "admission_lead_get", { p_tenant: tenantId, p_lead: id }); if (!r) throw new ApiError(404, "not_found"); return r; },
    leadAssign: (a: Actor, id: string, input: unknown) => call(db, "admission_lead_assign", { ...T(a), p_lead: id, p_to: s.assignInput.parse(input).to }),
    leadLost: (a: Actor, id: string, input: unknown) => call(db, "admission_lead_mark_lost", { ...T(a), p_lead: id, p_reason: s.lostInput.parse(input).reason }),
    followupCreate: (a: Actor, leadId: string, input: unknown) => { const i = s.followupInput.parse(input); return call<string>(db, "admission_followup_create", { ...T(a), p_lead: leadId, p_kind: i.kind, p_title: i.title, p_due_at: i.due_at, p_assigned_to: i.assigned_to ?? null }); },
    followupComplete: (a: Actor, id: string, input: unknown) => { const i = s.followupComplete.parse(input ?? {}); return call<string>(db, "admission_followup_complete", { ...T(a), p_id: id, p_outcome: i.outcome ?? null, p_cancel: i.cancel ?? false }); },
    callLog: (a: Actor, leadId: string, input: unknown) => call<string>(db, "admission_call_log_add", { ...T(a), p_lead: leadId, p_data: s.callInput.parse(input) }),
    duplicateResolve: (a: Actor, id: string, input: unknown) => call<J>(db, "admission_duplicate_resolve", { ...T(a), p_dup: id, p_decision: s.duplicateDecision.parse(input).decision }),
    sourceSave: (a: Actor, input: unknown) => { const i = s.sourceInput.parse(input); return call<string>(db, "admission_source_upsert", { ...T(a), p_key: i.key, p_name: i.name, p_kind: i.kind, p_active: i.active }); },
    counsellorSave: (a: Actor, input: unknown) => { const i = s.counsellorInput.parse(input); return call(db, "admission_counsellor_set", { ...T(a), p_user: i.user, p_active: i.active, p_max_open: i.max_open }); },

    // ---- form and application
    formCurrent: (tenantId: string) => call<J | null>(db, "admission_form_current", { p_tenant: tenantId }),
    formSave: (a: Actor, input: unknown) => call<J>(db, "admission_form_save", { ...T(a), p_fields: s.formInput.parse(input).fields }),
    formPublish: (a: Actor, versionId: string) => call<J>(db, "admission_form_publish", { ...T(a), p_version_id: versionId }),
    applicationStart: (a: Actor, input: unknown) => { const i = s.applicationStart.parse(input); return call<J>(db, "admission_application_start", { ...T(a), p_lead: i.lead, p_session: i.session, p_class: i.class }); },
    applicationGet: async (tenantId: string, id: string) => { const r = await call<J | null>(db, "admission_application_get", { p_tenant: tenantId, p_app: id }); if (!r) throw new ApiError(404, "not_found"); return r; },
    applicationSave: (a: Actor, id: string, input: unknown) => call(db, "admission_application_save", { ...T(a), p_app: id, p_data: s.applicationData.parse(input) }),
    applicationSubmit: (a: Actor, id: string) => call<J>(db, "admission_application_submit", { ...T(a), p_app: id }),
    applicationTransition: (a: Actor, id: string, input: unknown) => { const i = s.transitionInput.parse(input); return call<J>(db, "admission_application_transition", { ...T(a), p_app: id, p_to: i.to, p_reason: i.reason ?? null }); },

    /** Issues a family link. The token is returned ONCE here and never stored; only its hash is. */
    async applicantLinkIssue(a: Actor, appId: string, input: unknown) {
      const ttl = s.linkInput.parse(input ?? {}).ttl_hours, token = newApplicantToken();
      const r = await call<J>(db, "admission_applicant_access_issue", { ...T(a), p_app: appId, p_token_hash: hashApplicantToken(token), p_ttl_hours: ttl });
      return { ...r, token };
    },
    applicantLinkRevoke: (a: Actor, appId: string) => call<number>(db, "admission_applicant_access_revoke", { ...T(a), p_app: appId }),

    // ---- family side (token only; the school comes from the URL, never from the body)
    async applicantGet(tenantId: string, token: string) {
      const r = await call<J | null>(db, "admission_applicant_get", { p_tenant: tenantId, p_token_hash: hashApplicantToken(s.applicantToken.parse(token)) });
      if (!r) throw new ApiError(404, "not_found");
      return r;
    },
    applicantSave: (tenantId: string, token: string, input: unknown) => { const i = s.applicantSave.parse(input); return call<J>(db, "admission_applicant_save", { p_tenant: tenantId, p_token_hash: hashApplicantToken(s.applicantToken.parse(token)), p_data: i.data, p_submit: i.submit }); },
    applicantRespond: (tenantId: string, token: string, input: unknown) => { const i = s.applicantRespond.parse(input); return call<J>(db, "admission_applicant_respond", { p_tenant: tenantId, p_token_hash: hashApplicantToken(s.applicantToken.parse(token)), p_accept: i.accept, p_note: i.note ?? null }); },

    // ---- approvals (maker-checker is enforced in the database)
    approvalRequest: (a: Actor, appId: string, input: unknown) => { const i = s.approvalRequest.parse(input); return call<J>(db, "admission_approval_request", { ...T(a), p_app: appId, p_action: i.action, p_reason: i.reason, p_payload: i.payload ?? {} }); },
    approvalDecide: (a: Actor, id: string, input: unknown) => { const i = s.approvalDecision.parse(input); return call<J>(db, "admission_approval_decide", { ...T(a), p_approval: id, p_approve: i.approve, p_note: i.note ?? null }); },

    // ---- documents (Module 25 owns the file; we keep a reference and its verification)
    requirementSave: (a: Actor, input: unknown) => { const i = s.requirementInput.parse(input); return call<string>(db, "admission_doc_requirement_save", { ...T(a), p_key: i.key, p_label: i.label, p_mandatory: i.mandatory, p_class: i.class ?? null, p_active: i.active }); },
    docsGenerate: (a: Actor, appId: string) => call<number>(db, "admission_docs_generate", { ...T(a), p_app: appId }),
    docsList: (tenantId: string, appId: string) => call<J>(db, "admission_docs_list", { p_tenant: tenantId, p_app: appId }),
    /** Refuses a reference unless Module 25 confirms it. With no Module 25 wired, nothing can be attached: we never trust an unchecked file. */
    async docAttach(a: Actor, appId: string, requirement: string, input: unknown) {
      const ref = s.attachInput.parse(input).document_ref;
      const v = await ports.documents.check({ tenantId: a.tenantId, documentRef: ref });
      if (v.state === "source_unavailable") throw new ApiError(503, "documents_unavailable");
      if (v.state !== "available") throw new ApiError(422, "document_not_usable");
      return call<string>(db, "admission_doc_attach", { ...T(a), p_app: appId, p_requirement: requirement, p_document_ref: ref });
    },
    docVerify: (a: Actor, appId: string, requirement: string, input: unknown) => { const i = s.verifyInput.parse(input); return call<string>(db, "admission_doc_verify", { ...T(a), p_app: appId, p_requirement: requirement, p_accept: i.accept, p_reason: i.reason ?? null }); },
    docWaive: (a: Actor, appId: string, requirement: string, input: unknown) => call<string>(db, "admission_doc_waive", { ...T(a), p_app: appId, p_requirement: requirement, p_reason: s.waiveInput.parse(input).reason }),

    // ---- assessments and merit
    assessmentSave: (a: Actor, input: unknown) => { const i = s.assessmentInput.parse(input); return call<string>(db, "admission_assessment_save", { ...T(a), p_session: i.session, p_class: i.class, p_kind: i.kind, p_name: i.name, p_max: i.max, p_pass: i.pass ?? null }); },
    assessmentBook: (a: Actor, assessmentId: string, input: unknown) => { const i = s.bookingInput.parse(input); return call<J>(db, "admission_assessment_book", { ...T(a), p_assessment: assessmentId, p_app: i.application, p_when: i.when, p_venue: i.venue ?? null, p_panel: i.panel ?? null }); },
    assessmentScore: (a: Actor, bookingId: string, input: unknown) => { const i = s.scoreInput.parse(input); return call<J>(db, "admission_assessment_score", { ...T(a), p_booking: bookingId, p_status: i.status, p_marks: i.marks ?? null, p_remarks: i.remarks ?? null, p_reason: i.reason ?? null }); },
    policySave: (a: Actor, input: unknown) => { const i = s.policyInput.parse(input); return call<J>(db, "admission_merit_policy_save", { ...T(a), p_session: i.session, p_class: i.class, p_criteria: i.criteria }); },
    policyPublish: (a: Actor, id: string) => call<J>(db, "admission_merit_policy_publish", { ...T(a), p_policy: id }),
    meritGenerate: (a: Actor, policyId: string) => call<J>(db, "admission_merit_generate", { ...T(a), p_policy: policyId }),
    meritGet: async (tenantId: string, listId: string) => { const r = await call<J | null>(db, "admission_merit_get", { p_tenant: tenantId, p_list: listId }); if (!r) throw new ApiError(404, "not_found"); return r; },
    meritPublish: (a: Actor, listId: string) => call<J>(db, "admission_merit_publish", { ...T(a), p_list: listId }),

    // ---- seats, offers, waitlist
    seatsSet: (a: Actor, input: unknown) => { const i = s.seatsInput.parse(input); return call<J>(db, "admission_seats_set", { ...T(a), p_session: i.session, p_class: i.class, p_category: i.category, p_seats: i.seats }); },
    settingsSave: (a: Actor, input: unknown) => call<J>(db, "admission_settings_save", { ...T(a), p_data: s.settingsInput.parse(input) }),
    allocate: (a: Actor, listId: string, input: unknown) => call<J>(db, "admission_allocate", { ...T(a), p_list: listId, p_category: s.allocateInput.parse(input ?? {}).category }),
    offerMake: (a: Actor, appId: string, input: unknown) => { const i = s.offerInput.parse(input ?? {}); return call<J>(db, "admission_offer_make", { ...T(a), p_app: appId, p_category: i.category, p_override_approval: i.override_approval ?? null }); },
    offerRespond: (a: Actor, appId: string, input: unknown) => { const i = s.offerResponse.parse(input); return call<J>(db, "admission_offer_respond", { ...T(a), p_app: appId, p_accept: i.accept, p_note: i.note ?? null }); },

    // ---- application fee (Module 11 owns the money)
    /** Creates the fee charge, then asks Module 11 for an order. With no Module 11 wired the charge stays pending and the caller is told plainly. */
    async feeCharge(a: Actor, appId: string, idem: string) {
      const charge = await call<J>(db, "admission_fee_charge_create", { ...T(a), p_app: appId, p_idem: idem });
      if (!charge.charge_id || charge.status !== "pending") return { ...charge, order: "not_needed" };
      const order = await ports.payments.createOrder({ tenantId: a.tenantId, chargeId: String(charge.charge_id), amountPaise: Number(charge.amount_paise), reference: `admission:${appId}` });
      if (order.state !== "created") return { ...charge, order: "unavailable" };
      await call(db, "admission_fee_order_set", { ...T(a), p_charge: charge.charge_id, p_order_ref: order.orderRef });
      return { ...charge, order: "created", order_ref: order.orderRef };
    },
    feeWaive: (a: Actor, appId: string, input: unknown) => call<J>(db, "admission_fee_waive", { ...T(a), p_app: appId, p_approval: s.approvalRef.parse(input).approval }),
    /** Called by the Module 11 integration after IT has verified a payment. Never exposed as an unauthenticated route. */
    recordVerifiedPayment: (tenantId: string, chargeId: string, paymentRef: string, amountPaise: number) => call<J>(db, "admission_fee_payment_verified", { p_tenant: tenantId, p_charge: chargeId, p_payment_ref: paymentRef, p_amount_paise: amountPaise }),

    // ---- enrolment hand-off (Module 3 owns the student)
    enrolmentApprove: (a: Actor, appId: string, input: unknown) => call<J>(db, "admission_enrolment_approve", { ...T(a), p_app: appId, p_approval: s.approvalRef.parse(input).approval }),

    // ---- reporting and privacy
    dashboard: (tenantId: string, session?: string) => call<J>(db, "admission_dashboard", { p_tenant: tenantId, p_session: session ?? null }),
    erase: (a: Actor, input: unknown) => { const i = s.eraseInput.parse(input); return call<J>(db, "admission_erase_subject", { ...T(a), p_lead: i.lead ?? null, p_app: i.application ?? null, p_reason: i.reason }); },
  };
}
export type AdmissionsCrmService = ReturnType<typeof createAdmissionsCrmService>;
