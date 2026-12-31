import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 36 over the database functions. The database decides who may act: an IT duty the school gave the person, their campus, separation of duties on retirement,
 * disposal, repair verification, revocation and audit approval, one active assignment per device, and restricted devices. This layer validates request shapes, takes
 * the school and the person from the session, and turns a refused decision into HTTP 403. It stores nothing, calls no vendor or MDM, and never handles a password,
 * unlock code or licence key: a licence keeps only the name of a secret manager entry. Provider posture and installs arrive only through the service-role ingest
 * functions, for the M30 sync worker; nothing here claims a device is secure because a person typed it in.
 */
export interface ItActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
/** A refused decision is a plain 403. */
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", "not permitted"); return r; };
const n = <T>(v: T | undefined): T | null => (v === undefined ? null : v);
const without = <T extends J>(o: T, ...keys: string[]): J => { const c: J = { ...o }; for (const k of keys) delete c[k]; return c; };

export function createItAssetsService(db: Rpc) {
  const a = (x: ItActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rd = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const ad = async (fn: string, args: Record<string, unknown>) => allowed(await rd(fn, args));

  return {
    // duties and settings
    duties: (x: ItActor) => rd("itm_duty_list_v1", a(x)),
    myDuties: (x: ItActor) => rd("itm_my_duties_v1", a(x)),
    assignDuty: (x: ItActor, b: unknown) => { const v = parse(s.dutyAssign, b); return ad("itm_duty_assign_v1", { ...a(x), p_user_id: v.user_id, p_role: v.role, p_campus_id: n(v.campus_id), p_expires_at: n(v.expires_at) }); },
    endDuty: (x: ItActor, id: string) => rd("itm_duty_end_v1", { ...a(x), p_duty_id: id }),
    settings: (x: ItActor) => rd("itm_settings_v1", a(x)),
    saveSettings: (x: ItActor, b: unknown) => rd("itm_settings_v1", { ...a(x), p: parse(s.settingsSave, b) }),
    dashboard: (x: ItActor) => rd("itm_dashboard_v1", a(x)),

    // registry
    assets: (x: ItActor, q: unknown) => rd("itm_assets_v1", { ...a(x), p: parse(s.assetsQuery, q) }),
    createAsset: (x: ItActor, b: unknown) => rd("itm_asset_create_v1", { ...a(x), p: parse(s.assetCreate, b) }),
    assetFromFixed: (x: ItActor, fixedId: string, b: unknown) => rd("itm_asset_from_fixed_v1", { ...a(x), p_fixed_asset_id: fixedId, p: parse(s.assetFromFixed, b) }),
    asset: (x: ItActor, id: string) => rd("itm_asset_get_v1", { ...a(x), p_asset_id: id }),
    updateAsset: (x: ItActor, id: string, b: unknown) => { const v = parse(s.assetUpdate, b); return rd("itm_asset_update_v1", { ...a(x), p_asset_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    correctAsset: (x: ItActor, id: string, b: unknown) => { const v = parse(s.assetCorrect, b); return rd("itm_asset_correct_v1", { ...a(x), p_asset_id: id, p_field: v.field, p_value: v.value, p_reason: v.reason }); },
    duplicates: (x: ItActor, q: unknown) => { const v = parse(s.duplicatesQuery, q); return rd("itm_asset_duplicates_v1", { ...a(x), p_serial_no: n(v.serial_no), p_asset_tag: n(v.asset_tag) }); },
    transition: (x: ItActor, id: string, b: unknown) => { const v = parse(s.transition, b); return ad("itm_asset_transition_v1", { ...a(x), p_asset_id: id, p_to: v.to, p_reason: n(v.reason), p_expected_version: n(v.expected_version) }); },
    history: (x: ItActor, id: string) => rd("itm_asset_history_v1", { ...a(x), p_asset_id: id }),
    addInspection: (x: ItActor, id: string, b: unknown) => rd("itm_inspection_add_v1", { ...a(x), p_asset_id: id, p: parse(s.inspection, b) }),
    requestRetire: (x: ItActor, id: string, b: unknown) => rd("itm_retire_request_v1", { ...a(x), p_asset_id: id, p_reason: parse(s.retireRequest, b).reason }),
    decideRetire: (x: ItActor, id: string, b: unknown) => { const v = parse(s.retireDecide, b); return ad("itm_retire_decide_v1", { ...a(x), p_asset_id: id, p_approve: v.approve, p_note: n(v.note) }); },
    dispose: (x: ItActor, id: string, b: unknown) => ad("itm_dispose_v1", { ...a(x), p_asset_id: id, p: parse(s.dispose, b) }),
    relocate: (x: ItActor, id: string, b: unknown) => { const v = parse(s.relocate, b); return rd("itm_asset_relocate_v1", { ...a(x), p_asset_id: id, p_to_location_id: v.location_id, p_reason: v.reason }); },

    // assignment
    assign: (x: ItActor, id: string, b: unknown) => ad("itm_assign_v1", { ...a(x), p_asset_id: id, p: parse(s.assign, b) }),
    transfer: (x: ItActor, id: string, b: unknown) => ad("itm_transfer_v1", { ...a(x), p_asset_id: id, p: parse(s.transfer, b) }),
    returnDevice: (x: ItActor, assignmentId: string, b: unknown) => rd("itm_return_v1", { ...a(x), p_assignment_id: assignmentId, p: parse(s.returnDevice, b) }),
    acknowledge: (x: ItActor, assignmentId: string, b: unknown) => rd("itm_ack_v1", { ...a(x), p_assignment_id: assignmentId, p_on_behalf: parse(s.ack, b).on_behalf ?? false }),
    assignments: (x: ItActor, q: unknown) => rd("itm_assignments_v1", { ...a(x), p: parse(s.assignmentsQuery, q) }),
    myDevices: (x: ItActor) => rd("itm_my_devices_v1", a(x)),

    // classrooms and labs
    rooms: (x: ItActor, q: unknown) => rd("itm_rooms_v1", { ...a(x), p: parse(s.roomsQuery, q) }),
    room: (x: ItActor, locationId: string) => rd("itm_room_get_v1", { ...a(x), p_location_id: locationId }),
    saveRoom: (x: ItActor, b: unknown) => rd("itm_room_save_v1", { ...a(x), p: parse(s.roomSave, b) }),
    addReadiness: (x: ItActor, locationId: string, b: unknown) => rd("itm_readiness_add_v1", { ...a(x), p_location_id: locationId, p: parse(s.readiness, b) }),

    // service desk
    tickets: (x: ItActor, q: unknown) => rd("itm_tickets_v1", { ...a(x), p: parse(s.ticketsQuery, q) }),
    createTicket: (x: ItActor, b: unknown) => rd("itm_ticket_create_v1", { ...a(x), p: parse(s.ticketCreate, b) }),
    ticket: (x: ItActor, id: string) => rd("itm_ticket_get_v1", { ...a(x), p_ticket_id: id }),
    assignTicket: (x: ItActor, id: string, b: unknown) => rd("itm_ticket_assign_v1", { ...a(x), p_ticket_id: id, p_technician_user_id: parse(s.ticketAssign, b).technician_user_id }),
    progressTicket: (x: ItActor, id: string, b: unknown) => rd("itm_ticket_progress_v1", { ...a(x), p_ticket_id: id, p: parse(s.ticketProgress, b) }),
    verifyTicket: (x: ItActor, id: string, b: unknown) => ad("itm_ticket_verify_v1", { ...a(x), p_ticket_id: id, p: parse(s.ticketVerify, b) }),
    closeTicket: (x: ItActor, id: string, b: unknown) => { const v = parse(s.ticketClose, b); return rd("itm_ticket_close_v1", { ...a(x), p_ticket_id: id, p_cancel: v.cancel ?? false, p_note: n(v.note) }); },
    noteTicket: (x: ItActor, id: string, b: unknown) => rd("itm_ticket_note_v1", { ...a(x), p_ticket_id: id, p_body: parse(s.ticketNote, b).body }),

    // warranty, AMC, vendors
    contracts: (x: ItActor, q: unknown) => rd("itm_contracts_v1", { ...a(x), p: parse(s.contractsQuery, q) }),
    saveContract: (x: ItActor, b: unknown) => rd("itm_contract_save_v1", { ...a(x), p: parse(s.contractSave, b) }),
    expiring: (x: ItActor, q: unknown) => rd("itm_expiring_v1", { ...a(x), p_days: n(parse(s.expiringQuery, q).days) }),
    reviewVendor: (x: ItActor, vendorId: string, b: unknown) => { const v = parse(s.vendorReview, b); return rd("itm_vendor_review_v1", { ...a(x), p_vendor_id: vendorId, p_rating: v.rating, p_note: n(v.note), p_ticket_id: n(v.ticket_id) }); },
    vendorPerformance: (x: ItActor, vendorId: string) => rd("itm_vendor_performance_v1", { ...a(x), p_vendor_id: vendorId }),

    // software and licences
    software: (x: ItActor) => rd("itm_software_list_v1", a(x)),
    saveSoftware: (x: ItActor, b: unknown) => rd("itm_software_save_v1", { ...a(x), p: parse(s.softwareSave, b) }),
    licences: (x: ItActor, q: unknown) => rd("itm_licences_v1", { ...a(x), p: parse(s.licencesQuery, q) }),
    saveLicence: (x: ItActor, b: unknown) => rd("itm_licence_save_v1", { ...a(x), p: parse(s.licenceSave, b) }),
    recordInstall: (x: ItActor, licenceId: string, b: unknown) => rd("itm_install_record_v1", { ...a(x), p_licence_id: licenceId, p: parse(s.installRecord, b) }),
    removeInstall: (x: ItActor, installId: string) => rd("itm_install_remove_v1", { ...a(x), p_install_id: installId }),

    // security and compliance
    posture: (x: ItActor, id: string) => rd("itm_posture_get_v1", { ...a(x), p_asset_id: id }),
    setPosture: (x: ItActor, id: string, b: unknown) => rd("itm_posture_set_v1", { ...a(x), p_asset_id: id, p: parse(s.posture, b) }),
    reportIncident: (x: ItActor, id: string, b: unknown) => rd("itm_incident_report_v1", { ...a(x), p_asset_id: id, p: parse(s.incidentReport, b) }),
    incidents: (x: ItActor, q: unknown) => rd("itm_incidents_v1", { ...a(x), p_status: n(parse(s.incidentsQuery, q).status) }),
    resolveIncident: (x: ItActor, id: string, b: unknown) => { const v = parse(s.incidentResolve, b); return ad("itm_incident_resolve_v1", { ...a(x), p_incident_id: id, p_status: v.status, p_note: n(v.note), p_lift_restriction: v.lift_restriction ?? false }); },
    requestRevocation: (x: ItActor, id: string, b: unknown) => rd("itm_revocation_request_v1", { ...a(x), p_asset_id: id, p_reason: parse(s.revocationRequest, b).reason }),
    decideRevocation: (x: ItActor, id: string, b: unknown) => { const v = parse(s.revocationDecide, b); return ad("itm_revocation_decide_v1", { ...a(x), p_id: id, p_actioned: v.actioned, p_note: v.note }); },

    // verification audits
    audits: (x: ItActor, q: unknown) => rd("itm_audits_v1", { ...a(x), p_status: n(parse(s.auditsQuery, q).status) }),
    createAudit: (x: ItActor, b: unknown) => rd("itm_audit_create_v1", { ...a(x), p: parse(s.auditCreate, b) }),
    audit: (x: ItActor, id: string) => rd("itm_audit_get_v1", { ...a(x), p_id: id }),
    openAudit: (x: ItActor, id: string) => rd("itm_audit_open_v1", { ...a(x), p_id: id }),
    assignAudit: (x: ItActor, id: string, b: unknown) => { const v = parse(s.auditAssign, b); return rd("itm_audit_assign_v1", { ...a(x), p_id: id, p_user_id: v.user_id, p_location_id: n(v.location_id) }); },
    verifyAuditItem: (x: ItActor, itemId: string, b: unknown) => rd("itm_audit_verify_v1", { ...a(x), p_item_id: itemId, p: parse(s.auditVerify, b) }),
    resolveAuditItem: (x: ItActor, itemId: string, b: unknown) => rd("itm_audit_resolve_v1", { ...a(x), p_item_id: itemId, p_resolution: parse(s.auditResolve, b).resolution }),
    submitAudit: (x: ItActor, id: string) => rd("itm_audit_submit_v1", { ...a(x), p_id: id }),
    approveAudit: (x: ItActor, id: string) => ad("itm_audit_approve_v1", { ...a(x), p_id: id }),
    closeAudit: (x: ItActor, id: string) => rd("itm_audit_close_v1", { ...a(x), p_id: id }),

    // documents, reports, audit trail
    linkDocument: (x: ItActor, b: unknown) => { const v = parse(s.documentLink, b); return rd("itm_document_link_v1", { ...a(x), p_ref_type: v.ref_type, p_ref_id: v.ref_id, p_document_id: v.document_id, p_kind: v.kind }); },
    documents: (x: ItActor, q: unknown) => { const v = parse(s.documentsQuery, q); return rd("itm_documents_v1", { ...a(x), p_ref_type: v.ref_type, p_ref_id: v.ref_id }); },
    report: (x: ItActor, q: unknown) => rd("itm_report_v1", { ...a(x), p: parse(s.reportQuery, q) }),
    auditTrail: (x: ItActor, q: unknown) => { const v = parse(s.auditViewQuery, q); return rd("itm_audit_view_v1", { ...a(x), p_asset_id: n(v.asset_id), p_limit: v.limit ?? 100 }); },

    sweep: () => rd("itm_sweep_all_v1", {}),
  };
}
export type ItAssetsService = ReturnType<typeof createItAssetsService>;
