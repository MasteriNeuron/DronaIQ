import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import * as S from "./schemas";

type Any = Record<string, unknown>;
export interface MedicalCtx { tenantId: string; userId: string; role: string }

/** A database refusal becomes a safe API error. A 403 never says which rule refused; a 404 is used for anything out of the person's scope so existence is not revealed. */
export function mapMedicalError(e: unknown): never {
  if (e instanceof ApiError) throw e;
  if (e instanceof RpcError) {
    switch (e.code) {
      case "42501": throw new ApiError(403, "forbidden", "You do not have access to this record");
      case "P0404": throw new ApiError(404, "not_found", "That record was not found");
      case "P0409": throw new ApiError(409, "conflict", e.message.replace(/^.*?: /, ""));
      case "P0414": throw new ApiError(429, "rate_limited", e.message.replace(/^.*?: /, ""));
      case "22023": throw new ApiError(422, "invalid_value", e.message.replace(/^.*?: /, ""));
      default: throw new ApiError(500, "server_error");
    }
  }
  throw e;
}

/** Medical and welfare workflows. The person always comes from the session; the database checks role, designation, campus and the family relationship on every call. */
export function createMedicalService(db: Rpc) {
  const run = async <T = Any>(fn: string, args: Record<string, unknown>): Promise<T> => { try { return await call<T>(db, fn, args); } catch (e) { return mapMedicalError(e); } };
  const base = (c: MedicalCtx) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId });
  const id = (raw: unknown) => S.idParam.parse(raw);
  const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  const split = <T extends { expected_version?: number }>(b: T) => { const { expected_version, ...rest } = b; return { rest: clean(rest as Any), v: expected_version ?? null }; };
  const page = (q: Record<string, string | undefined>) => clean(S.listQuery.parse(q));
  return {
    designations: {
      list: (c: MedicalCtx) => run("medical_designation_list_v1", base(c)),
      save: (c: MedicalCtx, body: unknown) => run("medical_designation_save_v1", { ...base(c), p: clean(S.designationSchema.parse(body)) }),
    },
    dashboard: (c: MedicalCtx) => run("medical_dashboard_v1", base(c)),
    report: (c: MedicalCtx, q: Record<string, string | undefined>) => run("medical_report_v1", { ...base(c), p: clean(S.reportQuery.parse(q)) }),
    accessLog: (c: MedicalCtx, q: Record<string, string | undefined>) => run("medical_access_log_v1", { ...base(c), p: clean(S.logQuery.parse(q)) }),
    maintenance: (c: MedicalCtx) => run("medical_maintenance_v1", base(c)),
    alerts: (c: MedicalCtx, q: Record<string, string | undefined>) => run("medical_alerts_list_v1", { ...base(c), p: clean(S.pageQuery.extend({ campus_id: S.idParam.optional() }).parse(q)) }),
    student: {
      profile: (c: MedicalCtx, sid: string) => run("medical_profile_get_v1", { ...base(c), p_student_id: id(sid) }),
      saveProfile: (c: MedicalCtx, sid: string, body: unknown) => { const { rest, v } = split(S.profileSchema.parse(body)); return run("medical_profile_save_v1", { ...base(c), p_student_id: id(sid), p: rest, p_expected_version: v }); },
      alertCard: (c: MedicalCtx, sid: string) => run("medical_alert_card_v1", { ...base(c), p_student_id: id(sid) }),
      saveCondition: (c: MedicalCtx, sid: string, body: unknown) => { const { rest, v } = split(S.conditionSchema.parse(body)); return run("medical_condition_save_v1", { ...base(c), p_student_id: id(sid), p: rest, p_expected_version: v }); },
      saveContact: (c: MedicalCtx, sid: string, body: unknown) => run("medical_contact_save_v1", { ...base(c), p_student_id: id(sid), p: clean(S.contactSchema.parse(body)) }),
      consents: (c: MedicalCtx, sid: string) => run("medical_consent_list_v1", { ...base(c), p_student_id: id(sid) }),
      recordConsent: (c: MedicalCtx, sid: string, body: unknown) => run("medical_consent_record_v1", { ...base(c), p_student_id: id(sid), p: clean(S.consentSchema.parse(body)) }),
      medications: (c: MedicalCtx, sid: string) => run("medication_list_v1", { ...base(c), p_student_id: id(sid) }),
      saveMedication: (c: MedicalCtx, sid: string, body: unknown) => { const { rest, v } = split(S.medicationSchema.parse(body)); return run("medication_save_v1", { ...base(c), p_student_id: id(sid), p: rest, p_expected_version: v }); },
      medicationHistory: (c: MedicalCtx, sid: string, q: Record<string, string | undefined>) => run("medication_history_v1", { ...base(c), p_student_id: id(sid), p: clean(S.pageQuery.extend({ medication_id: S.idParam.optional() }).parse(q)) }),
      documents: (c: MedicalCtx, sid: string) => run("medical_doc_list_v1", { ...base(c), p_student_id: id(sid) }),
      linkDocument: (c: MedicalCtx, sid: string, body: unknown) => run("medical_doc_link_v1", { ...base(c), p_student_id: id(sid), p: clean(S.docLinkSchema.parse(body)) }),
      screenings: (c: MedicalCtx, sid: string) => run("screening_list_v1", { ...base(c), p_student_id: id(sid) }),
      saveScreening: (c: MedicalCtx, sid: string, body: unknown) => run("screening_save_v1", { ...base(c), p_student_id: id(sid), p: clean(S.screeningSchema.parse(body)) }),
      emergencyAccess: (c: MedicalCtx, sid: string, body: unknown) => run("emergency_access_v1", { ...base(c), p_student_id: id(sid), p: clean(S.emergencySchema.parse(body)) }),
      disclosures: (c: MedicalCtx, sid: string) => run("medical_disclosure_list_v1", { ...base(c), p_student_id: id(sid) }),
      disclose: (c: MedicalCtx, sid: string, body: unknown) => run("medical_disclosure_v1", { ...base(c), p_student_id: id(sid), p: clean(S.disclosureSchema.parse(body)) }),
    },
    consents: { revoke: (c: MedicalCtx, cid: string, body: unknown) => run("medical_consent_revoke_v1", { ...base(c), p_consent_id: id(cid), p_reason: S.revokeSchema.parse(body).reason }) },
    medications: { administer: (c: MedicalCtx, mid: string, body: unknown) => run("medication_administer_v1", { ...base(c), p_medication_id: id(mid), p: clean(S.administerSchema.parse(body)) }) },
    visits: {
      list: (c: MedicalCtx, q: Record<string, string | undefined>) => run("visit_list_v1", { ...base(c), p: page(q) }),
      get: (c: MedicalCtx, vid: string) => run("visit_get_v1", { ...base(c), p_visit_id: id(vid) }),
      open: (c: MedicalCtx, body: unknown) => { const { student_id, ...p } = S.visitOpenSchema.parse(body); return run("visit_open_v1", { ...base(c), p_student_id: student_id, p: clean(p) }); },
      update: (c: MedicalCtx, vid: string, body: unknown) => { const { rest, v } = split(S.visitUpdateSchema.parse(body)); return run("visit_update_v1", { ...base(c), p_visit_id: id(vid), p: rest, p_expected_version: v }); },
      close: (c: MedicalCtx, vid: string, body: unknown) => run("visit_close_v1", { ...base(c), p_visit_id: id(vid), p: clean(S.visitCloseSchema.parse(body ?? {})) }),
    },
    incidents: {
      list: (c: MedicalCtx, q: Record<string, string | undefined>) => run("incident_list_v1", { ...base(c), p: page(q) }),
      mine: (c: MedicalCtx) => run("incident_mine_v1", base(c)),
      get: (c: MedicalCtx, iid: string) => run("incident_get_v1", { ...base(c), p_incident_id: id(iid) }),
      report: (c: MedicalCtx, body: unknown) => { const { student_id, ...p } = S.incidentSchema.parse(body); return run("incident_report_v1", { ...base(c), p_student_id: student_id, p: clean(p) }); },
      event: (c: MedicalCtx, iid: string, body: unknown) => run("incident_event_v1", { ...base(c), p_incident_id: id(iid), p: clean(S.incidentEventSchema.parse(body)) }),
    },
    documents: {
      open: (c: MedicalCtx, did: string) => run("medical_doc_open_v1", { ...base(c), p_doc_id: id(did) }),
      remove: (c: MedicalCtx, did: string) => run("medical_doc_remove_v1", { ...base(c), p_doc_id: id(did) }),
    },
    immunizations: {
      list: (c: MedicalCtx, q: Record<string, string | undefined>) => run("immunization_list_v1", { ...base(c), p: page(q) }),
      save: (c: MedicalCtx, body: unknown) => { const { student_id, ...p } = S.immunizationSchema.parse(body); return run("immunization_save_v1", { ...base(c), p_student_id: student_id, p: clean(p) }); },
    },
    emergency: { list: (c: MedicalCtx, q: Record<string, string | undefined>) => run("emergency_access_list_v1", { ...base(c), p: clean(S.pageQuery.parse(q)) }) },
    inventory: {
      list: (c: MedicalCtx, q: Record<string, string | undefined>) => run("stock_list_v1", { ...base(c), p: clean(S.stockQuery.parse(q)) }),
      saveSupply: (c: MedicalCtx, body: unknown) => run("supply_save_v1", { ...base(c), p: clean(S.supplySchema.parse(body)) }),
      receive: (c: MedicalCtx, sid: string, body: unknown) => run("stock_receive_v1", { ...base(c), p_supply_id: id(sid), p: clean(S.receiveSchema.parse(body)) }),
      dispense: (c: MedicalCtx, sid: string, body: unknown) => run("stock_dispense_v1", { ...base(c), p_supply_id: id(sid), p: clean(S.dispenseSchema.parse(body)) }),
      expiryScan: (c: MedicalCtx) => run("expiry_scan_v1", base(c)),
    },
    parent: {
      notices: (c: MedicalCtx) => run("medical_parent_notices_v1", base(c)),
      ack: (c: MedicalCtx, nid: string) => run("notice_ack_v1", { ...base(c), p_notice_id: id(nid) }),
      view: (c: MedicalCtx, sid: string) => run("medical_parent_view_v1", { ...base(c), p_student_id: id(sid) }),
      consent: (c: MedicalCtx, sid: string, body: unknown) => run("medical_parent_consent_v1", { ...base(c), p_student_id: id(sid), p: clean(S.parentConsentSchema.parse(body)) }),
    },
    welfare: {
      refer: (c: MedicalCtx, body: unknown) => { const { student_id, ...p } = S.referralSchema.parse(body); return run("welfare_refer_v1", { ...base(c), p_student_id: student_id, p: clean(p) }); },
      myReferrals: (c: MedicalCtx) => run("welfare_my_referrals_v1", base(c)),
      referrals: (c: MedicalCtx, q: Record<string, string | undefined>) => run("welfare_referral_list_v1", { ...base(c), p: page(q) }),
      decline: (c: MedicalCtx, rid: string, body: unknown) => run("welfare_referral_decline_v1", { ...base(c), p_referral_id: id(rid), p_note: S.declineSchema.parse(body).note }),
      cases: (c: MedicalCtx, q: Record<string, string | undefined>) => run("welfare_case_list_v1", { ...base(c), p: clean(S.caseListQuery.parse(q)) }),
      openCase: (c: MedicalCtx, body: unknown) => { const { student_id, ...p } = S.caseOpenSchema.parse(body); return run("welfare_case_open_v1", { ...base(c), p_student_id: student_id, p: clean(p) }); },
      getCase: (c: MedicalCtx, cid: string) => run("welfare_case_get_v1", { ...base(c), p_case_id: id(cid) }),
      updateCase: (c: MedicalCtx, cid: string, body: unknown) => { const { rest, v } = split(S.caseUpdateSchema.parse(body)); return run("welfare_case_update_v1", { ...base(c), p_case_id: id(cid), p: rest, p_expected_version: v }); },
      notes: (c: MedicalCtx, cid: string) => run("welfare_notes_list_v1", { ...base(c), p_case_id: id(cid) }),
      addNote: (c: MedicalCtx, cid: string, body: unknown) => run("welfare_note_add_v1", { ...base(c), p_case_id: id(cid), p_body: S.noteSchema.parse(body).body }),
      saveFollowup: (c: MedicalCtx, cid: string, body: unknown) => run("welfare_followup_save_v1", { ...base(c), p_case_id: id(cid), p: clean(S.followupSchema.parse(body)) }),
      escalate: (c: MedicalCtx, cid: string, body: unknown) => run("welfare_escalate_v1", { ...base(c), p_case_id: id(cid), p: clean(S.escalateSchema.parse(body)) }),
      close: (c: MedicalCtx, cid: string, body: unknown) => { const b = S.closeSchema.parse(body); return run("welfare_case_close_v1", { ...base(c), p_case_id: id(cid), p_note: b.note, p_expected_version: b.expected_version ?? null }); },
    },
  };
}
export type MedicalService = ReturnType<typeof createMedicalService>;
