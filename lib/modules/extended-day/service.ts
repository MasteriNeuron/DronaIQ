import { call, type Rpc } from "@/lib/db/rpc";

export interface ExtActor {
  tenantId: string;
  userId: string;
}

export function createExtendedDayService(rpc: Rpc) {
  const go = <T = unknown>(fn: string, a: ExtActor, extra: Record<string, unknown> = {}) =>
    call<T>(rpc, fn, { p_tenant_id: a.tenantId, p_actor_id: a.userId, ...extra });

  return {
    // Duties & access
    myAccess: (a: ExtActor) => go("ext_my_access_v1", a),
    listDuties: (a: ExtActor) => go("ext_duty_list_v1", a),
    assignDuty: (a: ExtActor, p: { user_id: string; role: string; campus_id?: string | null }) =>
      go("ext_duty_assign_v1", a, {
        p_user_id: p.user_id,
        p_role: p.role,
        p_campus_id: p.campus_id ?? null,
      }),
    endDuty: (a: ExtActor, dutyId: string) =>
      go("ext_duty_end_v1", a, { p_duty_id: dutyId }),

    // Programmes & M24 clubs
    listProgrammes: (a: ExtActor, filters: Record<string, unknown> = {}) =>
      go("ext_programmes_list_v1", a, { p: filters }),
    saveProgramme: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_programme_save_v1", a, { p: payload }),
    setProgrammeStatus: (a: ExtActor, programmeId: string, status: string) =>
      go("ext_programme_status_v1", a, { p_programme_id: programmeId, p_status: status }),
    listClubLinks: (a: ExtActor) => go("ext_club_links_list_v1", a),
    saveClubLink: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_club_link_save_v1", a, { p: payload }),

    // Enrolments & waitlists
    listEnrolments: (a: ExtActor, filters: Record<string, unknown> = {}) =>
      go("ext_enrolments_list_v1", a, { p: filters }),
    enrol: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_enrol_v1", a, { p: payload }),
    decideEnrolment: (a: ExtActor, enrolmentId: string, approve: boolean, reason?: string | null) =>
      go("ext_enrolment_decide_v1", a, {
        p_enrolment_id: enrolmentId,
        p_approve: approve,
        p_reason: reason ?? null,
      }),
    promoteWaitlist: (a: ExtActor, enrolmentId: string) =>
      go("ext_waitlist_promote_v1", a, { p_enrolment_id: enrolmentId }),
    transferEnrolment: (a: ExtActor, enrolmentId: string, targetProgrammeId: string, reason?: string | null) =>
      go("ext_enrolment_transfer_v1", a, {
        p_enrolment_id: enrolmentId,
        p_target_programme_id: targetProgrammeId,
        p_reason: reason ?? null,
      }),
    cancelEnrolment: (a: ExtActor, enrolmentId: string, status: string, reason: string) =>
      go("ext_enrolment_cancel_v1", a, {
        p_enrolment_id: enrolmentId,
        p_status: status,
        p_reason: reason,
      }),

    // Sessions & staff supervision
    listSessions: (a: ExtActor, filters: Record<string, unknown> = {}) =>
      go("ext_sessions_list_v1", a, { p: filters }),
    createSession: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_session_create_v1", a, { p: payload }),
    checkSessionSupervision: (a: ExtActor, sessionId: string) =>
      go("ext_session_supervision_check_v1", a, { p_session_id: sessionId }),
    setSessionStatus: (a: ExtActor, sessionId: string, status: string, reason?: string | null) =>
      go("ext_session_status_v1", a, {
        p_session_id: sessionId,
        p_status: status,
        p_reason: reason ?? null,
      }),
    listStaff: (a: ExtActor, filters: Record<string, unknown> = {}) =>
      go("ext_staff_list_v1", a, { p: filters }),
    assignStaff: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_staff_assign_v1", a, { p: payload }),
    endStaffAssignment: (a: ExtActor, assignmentId: string) =>
      go("ext_staff_end_v1", a, { p_assignment_id: assignmentId }),

    // Attendance, check-in/out & pickup safety
    listAttendance: (a: ExtActor, filters: Record<string, unknown> = {}) =>
      go("ext_attendance_list_v1", a, { p: filters }),
    checkIn: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_checkin_v1", a, { p: payload }),
    checkOut: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_checkout_v1", a, { p: payload }),
    markAttendance: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_attendance_mark_v1", a, { p: payload }),
    correctAttendance: (a: ExtActor, attendanceId: string, status: string, reason: string) =>
      go("ext_attendance_correct_v1", a, {
        p_attendance_id: attendanceId,
        p_status: status,
        p_reason: reason,
      }),
    listPickupAuthorisations: (a: ExtActor, filters: Record<string, unknown> = {}) =>
      go("ext_pickup_auth_list_v1", a, { p: filters }),
    savePickupAuthorisation: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_pickup_auth_save_v1", a, { p: payload }),
    revokePickupAuthorisation: (a: ExtActor, authId: string) =>
      go("ext_pickup_auth_revoke_v1", a, { p_auth_id: authId }),
    listPickupEvents: (a: ExtActor, filters: Record<string, unknown> = {}) =>
      go("ext_pickup_events_list_v1", a, { p: filters }),

    // Billing bridge (M11 owner) & maker-checker refunds
    listBilling: (a: ExtActor) => go("ext_billing_list_v1", a),
    createBilling: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_billing_create_v1", a, { p: payload }),
    requestRefund: (a: ExtActor, billingId: string, reason: string) =>
      go("ext_billing_refund_request_v1", a, { p_billing_id: billingId, p_reason: reason }),
    decideRefund: (a: ExtActor, billingId: string, approve: boolean) =>
      go("ext_billing_refund_decide_v1", a, { p_billing_id: billingId, p_approve: approve }),

    // Safe M34 accommodations, M18 queued notifications, dashboard, reports, audit & portal
    safeAccommodations: (a: ExtActor, studentId: string) =>
      go("ext_safe_accommodations_v1", a, { p_student_id: studentId }),
    notifyProgramme: (a: ExtActor, payload: Record<string, unknown>) =>
      go("ext_notify_programme_v1", a, { p: payload }),
    dashboard: (a: ExtActor, campusId?: string | null) =>
      go("ext_dashboard_v1", a, { p_campus_id: campusId ?? null }),
    report: (a: ExtActor, kind: "participation" | "attendance" | "billing") =>
      go("ext_report_v1", a, { p_kind: kind }),
    listAudit: (a: ExtActor, limit = 50) =>
      go("ext_audit_list_v1", a, { p_limit: limit }),
    familyOverview: (a: ExtActor) => go("ext_family_overview_v1", a),
  };
}
