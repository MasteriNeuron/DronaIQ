import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 33 over the database functions. The database decides who may act (M27 roles, M28 campus, the person's alumni duty, separation of duties on campaign
 * approval, contribution confirmation and profile verification) and always finds the alumnus from the signed-in account, never from the request. This layer
 * validates request shapes, takes the school and the person from the session, and turns a refused decision into HTTP 403. It stores nothing, calls no payment
 * provider and logs no private text. A pledge is a commitment and a contribution is reported until a different finance person confirms it.
 */
export interface AlumniActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", String((r as J).denied)); return r; };
const n = <T>(v: T | undefined): T | null => (v === undefined ? null : v);
const without = <T extends J>(o: T, ...keys: string[]): J => { const c: J = { ...o }; for (const k of keys) delete c[k]; return c; };

export function createAlumniAdvancementService(db: Rpc) {
  const a = (x: AlumniActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rd = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);

  return {
    // staff duties
    staff: (x: AlumniActor) => rd("alu_staff_list_v1", a(x)),
    assignStaff: (x: AlumniActor, b: unknown) => { const v = parse(s.staffAssign, b); return rd("alu_staff_assign_v1", { ...a(x), p_user_id: v.user_id, p_role: v.role, p_campus_id: n(v.campus_id), p_valid_to: n(v.valid_to) }); },
    endStaff: (x: AlumniActor, id: string) => rd("alu_staff_end_v1", { ...a(x), p_staff_id: id }),

    // profiles (staff)
    profiles: (x: AlumniActor, q: unknown) => rd("alu_profiles_v1", { ...a(x), p: parse(s.profilesQuery, q) }),
    createProfile: (x: AlumniActor, b: unknown) => rd("alu_profile_create_v1", { ...a(x), p: parse(s.profileCreate, b) }),
    fromStudent: (x: AlumniActor, studentId: string, b: unknown) => rd("alu_profile_from_student_v1", { ...a(x), p_student_id: studentId, p: parse(s.profileFromStudent, b) }),
    profile: (x: AlumniActor, id: string) => rd("alu_profile_get_v1", { ...a(x), p_profile_id: id }),
    updateProfile: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.profileUpdate, b); return rd("alu_profile_update_v1", { ...a(x), p_profile_id: id, p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    decideProfile: async (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.decide, b); return allowed(await rd("alu_profile_decide_v1", { ...a(x), p_profile_id: id, p_approve: v.approve, p_note: n(v.note) })); },
    linkUser: (x: AlumniActor, id: string, b: unknown) => rd("alu_profile_link_user_v1", { ...a(x), p_profile_id: id, p_user_id: parse(s.linkUser, b).user_id }),
    duplicates: (x: AlumniActor, id: string) => rd("alu_profile_duplicates_v1", { ...a(x), p_profile_id: id }),
    saveAttendance: (x: AlumniActor, id: string, b: unknown) => rd("alu_attendance_save_v1", { ...a(x), p_profile_id: id, p: parse(s.attendanceSave, b) }),
    merge: (x: AlumniActor, keepId: string, b: unknown) => { const v = parse(s.merge, b); return rd("alu_profile_merge_v1", { ...a(x), p_keep_id: keepId, p_merge_id: v.merge_id, p_reason: v.reason }); },
    archive: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.archive, b); return rd("alu_profile_archive_v1", { ...a(x), p_profile_id: id, p_reason: v.reason, p_redact: v.redact ?? false }); },
    restore: (x: AlumniActor, id: string) => rd("alu_profile_restore_v1", { ...a(x), p_profile_id: id }),

    // self-service: the alumnus is always the signed-in person
    me: (x: AlumniActor) => rd("alu_me_v1", a(x)),
    updateMe: (x: AlumniActor, b: unknown) => { const v = parse(s.meUpdate, b); return rd("alu_me_update_v1", { ...a(x), p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    setPrivacy: (x: AlumniActor, b: unknown) => rd("alu_me_privacy_set_v1", { ...a(x), p: parse(s.privacySet, b) }),
    myHistory: (x: AlumniActor) => rd("alu_me_history_v1", a(x)),
    submitRequest: (x: AlumniActor, b: unknown) => { const v = parse(s.requestSubmit, b); return rd("alu_request_submit_v1", { ...a(x), p_kind: v.kind, p: v.payload, p_idempotency_key: v.idempotency_key }); },
    withdrawRequest: (x: AlumniActor, id: string) => rd("alu_request_withdraw_v1", { ...a(x), p_request_id: id }),
    requests: (x: AlumniActor, q: unknown) => rd("alu_requests_v1", { ...a(x), p: parse(s.requestsQuery, q) }),
    decideRequest: async (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.requestDecide, b); return allowed(await rd("alu_request_decide_v1", { ...a(x), p_request_id: id, p_approve: v.approve, p_note: n(v.note), p_publish: v.publish ?? false })); },
    stories: (x: AlumniActor, q: unknown) => rd("alu_stories_v1", { ...a(x), p: parse(s.storiesQuery, q) }),
    directory: (x: AlumniActor, q: unknown) => rd("alu_directory_v1", { ...a(x), p: parse(s.directoryQuery, q) }),

    // groups
    saveGroup: (x: AlumniActor, b: unknown) => rd("alu_group_save_v1", { ...a(x), p: parse(s.groupSave, b) }),
    groups: (x: AlumniActor, q: unknown) => rd("alu_groups_v1", { ...a(x), p: parse(s.groupsQuery, q) }),
    joinGroup: (x: AlumniActor, id: string) => rd("alu_group_join_v1", { ...a(x), p_group_id: id }),
    leaveGroup: (x: AlumniActor, id: string) => rd("alu_group_leave_v1", { ...a(x), p_group_id: id }),
    decideMember: async (x: AlumniActor, memberId: string, b: unknown) => { const v = parse(s.memberDecide, b); return allowed(await rd("alu_group_member_decide_v1", { ...a(x), p_member_id: memberId, p_approve: v.approve, p_note: n(v.note) })); },
    setMember: (x: AlumniActor, groupId: string, b: unknown) => { const v = parse(s.memberSet, b); return rd("alu_group_member_set_v1", { ...a(x), p_group_id: groupId, p_profile_id: v.profile_id, p_role: n(v.role), p_remove: v.remove ?? false }); },
    members: (x: AlumniActor, groupId: string) => rd("alu_group_members_v1", { ...a(x), p_group_id: groupId }),

    // mentoring
    setMentoring: (x: AlumniActor, b: unknown) => rd("alu_mentoring_set_v1", { ...a(x), p: parse(s.mentoringSet, b) }),
    candidates: (x: AlumniActor, q: unknown) => rd("alu_mentoring_candidates_v1", { ...a(x), p: parse(s.candidatesQuery, q) }),
    requestMentorship: (x: AlumniActor, b: unknown) => { const v = parse(s.mentorshipRequest, b); return rd("alu_mentorship_request_v1", { ...a(x), p_target_profile_id: v.target_profile_id, p_topic: v.topic, p_note: n(v.note), p_idempotency_key: v.idempotency_key }); },
    respondMentorship: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.mentorshipRespond, b); return rd("alu_mentorship_respond_v1", { ...a(x), p_mentorship_id: id, p_accept: v.accept, p_share_contact: n(v.share_contact) }); },
    endMentorship: (x: AlumniActor, id: string, b: unknown) => rd("alu_mentorship_end_v1", { ...a(x), p_mentorship_id: id, p_outcome: n(parse(s.mentorshipEnd, b).outcome) }),
    mentorship: (x: AlumniActor, id: string) => rd("alu_mentorship_get_v1", { ...a(x), p_mentorship_id: id }),
    logSession: (x: AlumniActor, id: string, b: unknown) => rd("alu_mentor_session_log_v1", { ...a(x), p_mentorship_id: id, p: parse(s.mentorSession, b) }),
    mentorships: (x: AlumniActor, q: unknown) => rd("alu_mentorships_v1", { ...a(x), p: parse(s.mentorshipsQuery, q) }),

    // volunteering
    saveOpportunity: (x: AlumniActor, b: unknown) => rd("alu_opportunity_save_v1", { ...a(x), p: parse(s.opportunitySave, b) }),
    opportunities: (x: AlumniActor, q: unknown) => rd("alu_opportunities_v1", { ...a(x), p: parse(s.opportunitiesQuery, q) }),
    signUp: (x: AlumniActor, id: string, b: unknown) => rd("alu_signup_v1", { ...a(x), p_opportunity_id: id, p_note: n(parse(s.signup, b).note) }),
    withdrawSignup: (x: AlumniActor, id: string) => rd("alu_signup_withdraw_v1", { ...a(x), p_opportunity_id: id }),
    decideSignup: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.signupDecide, b); return rd("alu_signup_decide_v1", { ...a(x), p_signup_id: id, p_status: v.status, p_hours: n(v.hours) }); },
    signups: (x: AlumniActor, id: string) => rd("alu_signups_v1", { ...a(x), p_opportunity_id: id }),

    // reunions and events (M24 owns the school event lifecycle; alumni RSVPs live here with a soft link)
    saveEvent: (x: AlumniActor, b: unknown) => rd("alu_event_save_v1", { ...a(x), p: parse(s.eventSave, b) }),
    proposeEvent: (x: AlumniActor, b: unknown) => rd("alu_event_propose_v1", { ...a(x), p: parse(s.eventPropose, b) }),
    decideEvent: async (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.decide, b); return allowed(await rd("alu_event_decide_v1", { ...a(x), p_event_id: id, p_approve: v.approve, p_note: n(v.note) })); },
    setEventStatus: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.eventStatus, b); return rd("alu_event_status_v1", { ...a(x), p_event_id: id, p_status: v.status, p_reason: n(v.reason) }); },
    events: (x: AlumniActor, q: unknown) => rd("alu_events_v1", { ...a(x), p: parse(s.eventsQuery, q) }),
    rsvp: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.rsvp, b); return rd("alu_rsvp_v1", { ...a(x), p_event_id: id, p: without(v, "idempotency_key"), p_idempotency_key: v.idempotency_key }); },
    cancelRsvp: (x: AlumniActor, id: string) => rd("alu_rsvp_cancel_v1", { ...a(x), p_event_id: id }),
    rsvps: (x: AlumniActor, id: string) => rd("alu_rsvps_v1", { ...a(x), p_event_id: id }),
    markAttendance: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.attendMark, b); return rd("alu_attend_mark_v1", { ...a(x), p_event_id: id, p_profile_id: v.profile_id, p_attended: v.attended }); },

    // fundraising
    saveCampaign: (x: AlumniActor, b: unknown) => { const v = parse(s.campaignSave, b); return rd("alu_campaign_save_v1", { ...a(x), p: without(v, "expected_version"), p_expected_version: n(v.expected_version) }); },
    submitCampaign: (x: AlumniActor, id: string) => rd("alu_campaign_submit_v1", { ...a(x), p_campaign_id: id }),
    decideCampaign: async (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.decide, b); return allowed(await rd("alu_campaign_decide_v1", { ...a(x), p_campaign_id: id, p_approve: v.approve, p_note: n(v.note) })); },
    publishCampaign: (x: AlumniActor, id: string) => rd("alu_campaign_publish_v1", { ...a(x), p_campaign_id: id }),
    closeCampaign: (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.campaignClose, b); return rd("alu_campaign_close_v1", { ...a(x), p_campaign_id: id, p_status: v.status, p_reason: v.reason }); },
    campaigns: (x: AlumniActor, q: unknown) => rd("alu_campaigns_v1", { ...a(x), p: parse(s.campaignsQuery, q) }),
    campaign: (x: AlumniActor, id: string) => rd("alu_campaign_get_v1", { ...a(x), p_campaign_id: id }),
    setDonorPreference: (x: AlumniActor, b: unknown) => rd("alu_donor_set_v1", { ...a(x), p: parse(s.donorSet, b) }),
    saveDonor: (x: AlumniActor, b: unknown) => rd("alu_donor_save_v1", { ...a(x), p: parse(s.donorSave, b) }),
    donors: (x: AlumniActor, q: unknown) => rd("alu_donors_v1", { ...a(x), p: parse(s.donorsQuery, q) }),
    createPledge: (x: AlumniActor, b: unknown) => rd("alu_pledge_create_v1", { ...a(x), p: parse(s.pledgeCreate, b) }),
    cancelPledge: (x: AlumniActor, id: string, b: unknown) => rd("alu_pledge_cancel_v1", { ...a(x), p_pledge_id: id, p_reason: parse(s.pledgeCancel, b).reason }),
    pledges: (x: AlumniActor, q: unknown) => rd("alu_pledges_v1", { ...a(x), p: parse(s.pledgesQuery, q) }),
    recordContribution: (x: AlumniActor, b: unknown) => rd("alu_contribution_record_v1", { ...a(x), p: parse(s.contributionRecord, b) }),
    decideContribution: async (x: AlumniActor, id: string, b: unknown) => { const v = parse(s.contributionDecide, b); return allowed(await rd("alu_contribution_decide_v1", { ...a(x), p_contribution_id: id, p_approve: v.approve, p_note: n(v.note) })); },
    reverseContribution: (x: AlumniActor, id: string, b: unknown) => rd("alu_contribution_reverse_v1", { ...a(x), p_contribution_id: id, p_reason: parse(s.contributionReverse, b).reason }),
    contributions: (x: AlumniActor, q: unknown) => rd("alu_contributions_v1", { ...a(x), p: parse(s.contributionsQuery, q) }),

    // documents, announcements, reports, export, audit
    linkDocument: (x: AlumniActor, b: unknown) => { const v = parse(s.documentLink, b); return rd("alu_document_link_v1", { ...a(x), p_ref_type: v.ref_type, p_ref_id: v.ref_id, p_document_id: v.document_id, p_kind: v.kind }); },
    unlinkDocument: (x: AlumniActor, linkId: string) => rd("alu_document_unlink_v1", { ...a(x), p_link_id: linkId }),
    documents: (x: AlumniActor, q: unknown) => { const v = parse(s.documentsQuery, q); return rd("alu_documents_v1", { ...a(x), p_ref_type: v.ref_type, p_ref_id: v.ref_id }); },
    announce: (x: AlumniActor, b: unknown) => rd("alu_announce_v1", { ...a(x), p: parse(s.announce, b) }),
    report: (x: AlumniActor, kind: string, q: unknown) => {
      if (!(s.REPORTS as readonly string[]).includes(kind)) throw new ApiError(404, "not_found", "unknown report");
      return rd("alu_report_v1", { ...a(x), p_kind: kind, p: parse(s.reportQuery, q) });
    },
    dashboard: (x: AlumniActor, q: unknown) => rd("alu_dashboard_v1", { ...a(x), p: parse(s.reportQuery, q) }),
    export: (x: AlumniActor, kind: string, q: unknown) => {
      if (!(s.EXPORTS as readonly string[]).includes(kind)) throw new ApiError(404, "not_found", "unknown export");
      return rd("alu_export_v1", { ...a(x), p_kind: kind, p: parse(s.exportQuery, q) });
    },
    audit: (x: AlumniActor, q: unknown) => rd("alu_audit_v1", { ...a(x), p: parse(s.auditQuery, q) }),
    /** Cron: close finished campaigns, expire stale mentorship requests, close past opportunities, complete past events. */
    sweep: () => rd("alu_sweep_v1", {}),
  };
}
export type AlumniAdvancementService = ReturnType<typeof createAlumniAdvancementService>;
