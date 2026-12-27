import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";
import { istToday } from "@/lib/admin/format";

/**
 * Module 31 over the database functions. The database decides who may act (M27 roles, M28 campus, the person's hostel duty, M4's family rule) and
 * refuses decisions on your own request. This layer validates request shapes, takes the school and the person from the session (never from the body),
 * and turns a refused decision into HTTP 403. It stores nothing and logs no private text.
 */
export interface HostelActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", String((r as J).denied)); return r; };

export function createHostelService(db: Rpc) {
  const a = (x: HostelActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // The database functions return JSON documents the routes pass straight through.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const r = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const rd = <T = unknown>(fn: string, args: Record<string, unknown>) => r<T>(fn, args);

  return {
    // structure
    hostels: (x: HostelActor, q: unknown) => rd("hst_hostel_list_v1", { ...a(x), p: parse(s.hostelQuery, q) }),
    createHostel: (x: HostelActor, b: unknown) => rd("hst_hostel_create_v1", { ...a(x), p: parse(s.hostelCreate, b) }),
    hostel: (x: HostelActor, id: string) => rd("hst_hostel_get_v1", { ...a(x), p_hostel_id: id }),
    updateHostel: (x: HostelActor, id: string, b: unknown) => { const { expected_version, ...p } = parse(s.hostelUpdate, b); return rd("hst_hostel_update_v1", { ...a(x), p_hostel_id: id, p, p_expected_version: expected_version ?? null }); },
    structure: (x: HostelActor, id: string) => rd("hst_structure_v1", { ...a(x), p_hostel_id: id }),
    setBuilding: (x: HostelActor, id: string, b: unknown) => rd("hst_building_set_v1", { ...a(x), p_hostel_id: id, p: parse(s.buildingSet, b) }),
    roomTypes: (x: HostelActor) => rd("hst_room_type_list_v1", a(x)),
    setRoomType: (x: HostelActor, b: unknown) => rd("hst_room_type_set_v1", { ...a(x), p: parse(s.roomTypeSet, b) }),
    setRoom: (x: HostelActor, id: string, b: unknown) => rd("hst_room_set_v1", { ...a(x), p_hostel_id: id, p: parse(s.roomSet, b) }),
    generateBeds: (x: HostelActor, roomId: string, b: unknown) => rd("hst_beds_generate_v1", { ...a(x), p_room_id: roomId, p_count: parse(s.bedsGenerate, b).count ?? null }),
    setBedStatus: (x: HostelActor, bedId: string, b: unknown) => rd("hst_bed_status_v1", { ...a(x), p_bed_id: bedId, p_status: parse(s.bedStatus, b).status }),
    staff: (x: HostelActor, id: string) => rd("hst_staff_list_v1", { ...a(x), p_hostel_id: id }),
    assignStaff: (x: HostelActor, id: string, b: unknown) => { const v = parse(s.staffAssign, b); return rd("hst_staff_assign_v1", { ...a(x), p_hostel_id: id, p_user_id: v.user_id, p_role: v.role, p_can_decide: v.can_decide ?? false, p_valid_to: v.valid_to ?? null }); },
    endStaff: (x: HostelActor, staffId: string) => rd("hst_staff_end_v1", { ...a(x), p_staff_id: staffId }),

    // applications, offers, allocation
    applications: (x: HostelActor, q: unknown) => rd("hst_application_list_v1", { ...a(x), p: parse(s.applicationQuery, q) }),
    apply: (x: HostelActor, b: unknown) => rd("hst_apply_v1", { ...a(x), p: parse(s.applicationCreate, b) }),
    decideApplication: async (x: HostelActor, id: string, b: unknown) => { const v = parse(s.applicationDecision, b); return allowed(await rd("hst_application_decide_v1", { ...a(x), p_application_id: id, p_decision: v.decision, p_note: v.note ?? null, p_priority: v.priority ?? null })); },
    withdrawApplication: (x: HostelActor, id: string) => rd("hst_application_withdraw_v1", { ...a(x), p_application_id: id }),
    offer: async (x: HostelActor, applicationId: string, b: unknown) => { const v = parse(s.offerCreate, b); return allowed(await rd("hst_offer_v1", { ...a(x), p_application_id: applicationId, p_bed_id: v.bed_id ?? null, p_valid_from: v.valid_from ?? null, p_valid_to: v.valid_to ?? null, p_expires_hours: v.expires_hours ?? 72 })); },
    respond: (x: HostelActor, allocationId: string, b: unknown) => rd("hst_offer_respond_v1", { ...a(x), p_allocation_id: allocationId, p_accept: parse(s.offerRespond, b).accept }),
    checkIn: (x: HostelActor, allocationId: string) => rd("hst_check_in_v1", { ...a(x), p_allocation_id: allocationId }),
    checkOut: (x: HostelActor, allocationId: string, b: unknown) => rd("hst_check_out_v1", { ...a(x), p_allocation_id: allocationId, p_reason: parse(s.reasonBody, b).reason }),
    cancel: (x: HostelActor, allocationId: string, b: unknown) => rd("hst_cancel_v1", { ...a(x), p_allocation_id: allocationId, p_reason: parse(s.reasonBody, b).reason }),
    renew: (x: HostelActor, allocationId: string, b: unknown) => { const v = parse(s.renewBody, b); return rd("hst_renew_v1", { ...a(x), p_allocation_id: allocationId, p_session_id: v.session_id, p_expires_hours: v.expires_hours ?? 168 }); },
    retryBilling: (x: HostelActor, allocationId: string) => rd("hst_bill_v1", { ...a(x), p_allocation_id: allocationId }),
    allocations: (x: HostelActor, q: unknown) => rd("hst_allocation_list_v1", { ...a(x), p: parse(s.allocationQuery, q) }),
    history: (x: HostelActor, studentId: string) => rd("hst_allocation_history_v1", { ...a(x), p_student_id: studentId }),
    requestTransfer: (x: HostelActor, allocationId: string, b: unknown) => { const v = parse(s.transferRequest, b); return rd("hst_transfer_request_v1", { ...a(x), p_allocation_id: allocationId, p_to_bed_id: v.to_bed_id, p_reason: v.reason }); },
    decideTransfer: async (x: HostelActor, id: string, b: unknown) => { const v = parse(s.transferDecision, b); return allowed(await rd("hst_transfer_decide_v1", { ...a(x), p_transfer_id: id, p_approve: v.approve, p_note: v.note ?? null })); },
    transfers: (x: HostelActor, hostelId: string, q: unknown) => rd("hst_transfer_list_v1", { ...a(x), p_hostel_id: hostelId, p_status: parse(s.transferQuery, q).status ?? null }),

    // leave and pass
    leaves: (x: HostelActor, q: unknown) => rd("hst_leave_list_v1", { ...a(x), p: parse(s.leaveQuery, q) }),
    requestLeave: (x: HostelActor, b: unknown) => rd("hst_leave_request_v1", { ...a(x), p: parse(s.leaveCreate, b) }),
    consentLeave: (x: HostelActor, id: string) => rd("hst_leave_consent_v1", { ...a(x), p_leave_id: id }),
    decideLeave: async (x: HostelActor, id: string, b: unknown) => { const v = parse(s.leaveDecision, b); return allowed(await rd("hst_leave_decide_v1", { ...a(x), p_leave_id: id, p_approve: v.approve, p_note: v.note ?? null })); },
    departLeave: (x: HostelActor, id: string) => rd("hst_leave_depart_v1", { ...a(x), p_leave_id: id }),
    returnLeave: (x: HostelActor, id: string, b: unknown) => rd("hst_leave_return_v1", { ...a(x), p_leave_id: id, p_note: parse(s.returnBody, b).note ?? null }),
    cancelLeave: (x: HostelActor, id: string) => rd("hst_leave_cancel_v1", { ...a(x), p_leave_id: id }),

    // roll-call
    rollcalls: (x: HostelActor, hostelId: string, q: unknown) => { const v = parse(s.rollcallQuery, q); return rd("hst_rollcall_list_v1", { ...a(x), p_hostel_id: hostelId, p_from: v.from ?? null, p_to: v.to ?? null }); },
    openRollcall: (x: HostelActor, hostelId: string, b: unknown) => { const v = parse(s.rollcallOpen, b); return rd("hst_rollcall_open_v1", { ...a(x), p_hostel_id: hostelId, p_roll_date: v.roll_date, p_session: v.session }); },
    rollcall: (x: HostelActor, id: string) => rd("hst_rollcall_get_v1", { ...a(x), p_rollcall_id: id }),
    markRollcall: (x: HostelActor, id: string, b: unknown) => rd("hst_rollcall_mark_v1", { ...a(x), p_rollcall_id: id, p_marks: parse(s.rollcallMarks, b).marks }),
    finalizeRollcall: (x: HostelActor, id: string) => rd("hst_rollcall_finalize_v1", { ...a(x), p_rollcall_id: id }),

    // incidents (restricted)
    incidents: (x: HostelActor, hostelId: string, q: unknown) => rd("hst_incident_list_v1", { ...a(x), p_hostel_id: hostelId, p: parse(s.incidentQuery, q) }),
    reportIncident: (x: HostelActor, hostelId: string, b: unknown) => rd("hst_incident_report_v1", { ...a(x), p_hostel_id: hostelId, p: parse(s.incidentCreate, b) }),
    incident: (x: HostelActor, id: string) => rd("hst_incident_get_v1", { ...a(x), p_incident_id: id }),
    updateIncident: async (x: HostelActor, id: string, b: unknown) => allowed(await rd("hst_incident_update_v1", { ...a(x), p_incident_id: id, p: parse(s.incidentUpdate, b) })),

    // visitors
    visitors: (x: HostelActor, q: unknown) => rd("hst_visitor_list_v1", { ...a(x), p: parse(s.visitorQuery, q) }),
    requestVisitor: (x: HostelActor, b: unknown) => { const { hostel_id, ...p } = parse(s.visitorCreate, b); return rd("hst_visitor_request_v1", { ...a(x), p_hostel_id: hostel_id, p }); },
    decideVisitor: async (x: HostelActor, id: string, b: unknown) => { const v = parse(s.visitorDecision, b); return allowed(await rd("hst_visitor_decide_v1", { ...a(x), p_visitor_id: id, p_approve: v.approve, p_note: v.note ?? null })); },
    visitorIn: (x: HostelActor, id: string, b: unknown) => rd("hst_visitor_in_v1", { ...a(x), p_visitor_id: id, p_gate_visitor_id: parse(s.visitorIn, b).gate_visitor_id ?? null }),
    visitorOut: (x: HostelActor, id: string) => rd("hst_visitor_out_v1", { ...a(x), p_visitor_id: id }),

    // complaints and maintenance, notices
    requests: (x: HostelActor, q: unknown) => rd("hst_request_list_v1", { ...a(x), p: parse(s.requestQuery, q) }),
    createRequest: (x: HostelActor, b: unknown) => { const { hostel_id, ...p } = parse(s.requestCreate, b); return rd("hst_request_create_v1", { ...a(x), p_hostel_id: hostel_id, p }); },
    linkRequest: (x: HostelActor, id: string, b: unknown) => { const v = parse(s.requestLink, b); return rd("hst_request_link_v1", { ...a(x), p_request_id: id, p_fac_request_id: v.fac_request_id ?? null, p_desk_ticket_id: v.desk_ticket_id ?? null }); },
    resolveRequest: (x: HostelActor, id: string, b: unknown) => { const v = parse(s.requestResolve, b); return rd("hst_request_resolve_v1", { ...a(x), p_request_id: id, p_status: v.status, p_resolution: v.resolution }); },
    publishNotice: (x: HostelActor, hostelId: string, b: unknown) => { const v = parse(s.noticePublish, b); return rd("hst_notice_publish_v1", { ...a(x), p_hostel_id: hostelId, p_title: v.title, p_body: v.body, p_audience: v.audience ?? "guardians" }); },

    // dashboards, reports, audit, family, other modules
    dashboard: (x: HostelActor) => rd("hst_dashboard_v1", a(x)),
    report: (x: HostelActor, kind: string, q: unknown) => {
      if (!(s.REPORT_KINDS as readonly string[]).includes(kind)) throw new ApiError(404, "not_found", "unknown report");
      return rd("hst_report_v1", { ...a(x), p_kind: kind, p: parse(s.reportQuery, q) });
    },
    audit: (x: HostelActor, q: unknown) => rd("hst_events_list_v1", { ...a(x), p: parse(s.auditQuery, q) }),
    family: (x: HostelActor, studentId: string) => rd("hst_family_overview_v1", { ...a(x), p_student_id: studentId }),
    /** M32 contract: the boarders to feed on a date. Names, class and room only; nothing medical or dietary. */
    messRoster: (x: HostelActor, hostelId: string, q: unknown) => rd("hst_mess_roster_v1", { ...a(x), p_hostel_id: hostelId, p_on: parse(s.rosterQuery, q).on ?? istToday() }),
    /** M25 contract, service role only: does the student owe the hostel anything? */
    clearance: (tenantId: string, studentId: string) => rd("hst_clearance_v1", { p_tenant_id: tenantId, p_student_id: studentId }),
    /** Cron: expire offers and visits, mark late returns overdue and missing, tell the people who need to know. */
    sweep: () => rd("hst_sweep_v1", {}),
  };
}
export type HostelService = ReturnType<typeof createHostelService>;
