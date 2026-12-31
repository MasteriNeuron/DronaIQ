import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import * as s from "./schemas";

/**
 * Module 38 over the database functions. The database decides who may act: a helpdesk duty the school gave the person (never implied by a principal, administrator or teaching role), their campus (M28),
 * their queue, ownership of a request, separation of duties on approvals and article publication, and what each person may see (requester view versus staff view, internal notes never to a requester).
 * This layer validates request shapes, takes the school and the person from the session, and turns a refused decision into HTTP 403. It stores nothing, sends no message itself (M18 notices are queued
 * by the database, never delivered here), and never reads or writes a medical or safeguarding record.
 */
export interface HdkActor { tenantId: string; userId: string }
type J = Record<string, unknown>;
const parse = <T>(schema: { parse(v: unknown): T }, v: unknown): T => schema.parse(v ?? {});
/** A refused decision is a plain 403. */
const allowed = <T>(r: T): T => { if (r && typeof r === "object" && "denied" in (r as J) && (r as J).denied) throw new ApiError(403, "forbidden", "not permitted"); return r; };
const n = <T>(v: T | undefined): T | null => (v === undefined ? null : v);
const without = <T extends J>(o: T, ...keys: string[]): J => { const c: J = { ...o }; for (const k of keys) delete c[k]; return c; };

export function createHelpdeskService(db: Rpc) {
  const a = (x: HdkActor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const rd = <T = any>(fn: string, args: Record<string, unknown>) => call<T>(db, fn, args);
  const ad = async (fn: string, args: Record<string, unknown>) => allowed(await rd(fn, args));

  return {
    duties: (x: HdkActor) => {  return ad("hdk_duty_list_v1", { ...a(x) }); },
    assignDuty: (x: HdkActor, b: unknown) => { const v = parse(s.dutyAssign, b); return ad("hdk_duty_assign_v1", { ...a(x), p_user_id: n(v.user_id), p_role: n(v.role), p_campus_id: n(v.campus_id) }); },
    myDuties: (x: HdkActor) => {  return ad("hdk_my_duties_v1", { ...a(x) }); },
    endDuty: (x: HdkActor, id: string) => {  return ad("hdk_duty_end_v1", { ...a(x), p_duty_id: id }); },
    dashboard: (x: HdkActor) => {  return ad("hdk_dashboard_v1", { ...a(x) }); },
    categories: (x: HdkActor) => {  return ad("hdk_categories_v1", { ...a(x) }); },
    createCategory: (x: HdkActor, b: unknown) => {  return ad("hdk_category_create_v1", { ...a(x), p: parse(s.categoryCreate, b) }); },
    updateCategory: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_category_update_v1", { ...a(x), p_category_id: id, p: parse(s.categoryUpdate, b) }); },
    calendars: (x: HdkActor) => {  return ad("hdk_calendars_v1", { ...a(x) }); },
    createCalendar: (x: HdkActor, b: unknown) => {  return ad("hdk_calendar_create_v1", { ...a(x), p: parse(s.calendarCreate, b) }); },
    updateCalendar: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_calendar_update_v1", { ...a(x), p_calendar_id: id, p: parse(s.calendarUpdate, b) }); },
    slaPolicies: (x: HdkActor) => {  return ad("hdk_sla_policies_v1", { ...a(x) }); },
    createSlaPolicy: (x: HdkActor, b: unknown) => {  return ad("hdk_sla_policy_create_v1", { ...a(x), p: parse(s.slaPolicyCreate, b) }); },
    updateSlaPolicy: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_sla_policy_update_v1", { ...a(x), p_policy_id: id, p: parse(s.slaPolicyUpdate, b) }); },
    teams: (x: HdkActor) => {  return ad("hdk_teams_v1", { ...a(x) }); },
    createTeam: (x: HdkActor, b: unknown) => {  return ad("hdk_team_create_v1", { ...a(x), p: parse(s.teamCreate, b) }); },
    updateTeam: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_team_update_v1", { ...a(x), p_team_id: id, p: parse(s.teamUpdate, b) }); },
    setTeamMember: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_team_member_set_v1", { ...a(x), p_team_id: id, p: parse(s.teamMember, b) }); },
    setAvailability: (x: HdkActor, b: unknown) => { const v = parse(s.availability, b); return ad("hdk_availability_v1", { ...a(x), p_available: n(v.available) }); },
    queues: (x: HdkActor) => {  return ad("hdk_queues_v1", { ...a(x) }); },
    createQueue: (x: HdkActor, b: unknown) => {  return ad("hdk_queue_create_v1", { ...a(x), p: parse(s.queueCreate, b) }); },
    updateQueue: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_queue_update_v1", { ...a(x), p_queue_id: id, p: parse(s.queueUpdate, b) }); },
    services: (x: HdkActor, q: unknown) => {  return ad("hdk_services_v1", { ...a(x), p: parse(s.servicesQuery, q) }); },
    createService: (x: HdkActor, b: unknown) => {  return ad("hdk_service_create_v1", { ...a(x), p: parse(s.serviceCreate, b) }); },
    service: (x: HdkActor, id: string) => {  return ad("hdk_service_get_v1", { ...a(x), p_service_id: id }); },
    updateService: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_service_update_v1", { ...a(x), p_service_id: id, p: parse(s.serviceUpdate, b) }); },
    retireService: (x: HdkActor, id: string) => {  return ad("hdk_service_retire_v1", { ...a(x), p_service_id: id }); },
    tickets: (x: HdkActor, q: unknown) => {  return ad("hdk_tickets_v1", { ...a(x), p: parse(s.ticketsQuery, q) }); },
    createTicket: (x: HdkActor, b: unknown) => { const v = parse(s.ticketCreate, b); return ad("hdk_ticket_create_v1", { ...a(x), p: without(v, "idempotency_key"), p_idempotency_key: v.idempotency_key }); },
    ticket: (x: HdkActor, id: string) => {  return ad("hdk_ticket_get_v1", { ...a(x), p_ticket_id: id }); },
    lookup: (x: HdkActor, id: string) => {  return ad("hdk_ticket_lookup_v1", { ...a(x), p_ticket_id: id }); },
    acknowledge: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.expectedVersion, b); return ad("hdk_ticket_acknowledge_v1", { ...a(x), p_ticket_id: id, p_expected_version: n(v.expected_version) }); },
    triage: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_ticket_triage_v1", { ...a(x), p_ticket_id: id, p: parse(s.triage, b) }); },
    assign: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_ticket_assign_v1", { ...a(x), p_ticket_id: id, p: parse(s.assign, b) }); },
    take: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.expectedVersion, b); return ad("hdk_ticket_take_v1", { ...a(x), p_ticket_id: id, p_expected_version: n(v.expected_version) }); },
    setStatus: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.statusChange, b); return ad("hdk_ticket_status_v1", { ...a(x), p_ticket_id: id, p_to: n(v.to), p_note: n(v.note), p_expected_version: n(v.expected_version) }); },
    resolve: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_ticket_resolve_v1", { ...a(x), p_ticket_id: id, p: parse(s.resolve, b) }); },
    close: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.expectedVersion, b); return ad("hdk_ticket_close_v1", { ...a(x), p_ticket_id: id, p_expected_version: n(v.expected_version) }); },
    reopen: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.reasonVersion, b); return ad("hdk_ticket_reopen_v1", { ...a(x), p_ticket_id: id, p_reason: n(v.reason), p_expected_version: n(v.expected_version) }); },
    cancel: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.reasonVersion, b); return ad("hdk_ticket_cancel_v1", { ...a(x), p_ticket_id: id, p_reason: n(v.reason), p_expected_version: n(v.expected_version) }); },
    duplicate: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.duplicate, b); return ad("hdk_ticket_duplicate_v1", { ...a(x), p_ticket_id: id, p_of_id: n(v.duplicate_of), p_expected_version: n(v.expected_version) }); },
    rate: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.rating, b); return ad("hdk_rating_submit_v1", { ...a(x), p_ticket_id: id, p_rating: n(v.rating), p_comment: n(v.comment) }); },
    escalate: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.reasonVersion, b); return ad("hdk_escalate_v1", { ...a(x), p_ticket_id: id, p_reason: n(v.reason), p_expected_version: n(v.expected_version) }); },
    slaRecalc: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.reasonVersion, b); return ad("hdk_sla_recalc_v1", { ...a(x), p_ticket_id: id, p_reason: n(v.reason), p_expected_version: n(v.expected_version) }); },
    messages: (x: HdkActor, id: string) => {  return ad("hdk_messages_v1", { ...a(x), p_ticket_id: id }); },
    addMessage: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_message_add_v1", { ...a(x), p_ticket_id: id, p: parse(s.message, b) }); },
    attachments: (x: HdkActor, id: string) => {  return ad("hdk_attachments_v1", { ...a(x), p_ticket_id: id }); },
    addAttachment: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_attachment_add_v1", { ...a(x), p_ticket_id: id, p: parse(s.attachmentAdd, b) }); },
    attachmentDocument: (x: HdkActor, id: string, aid: string) => {  return ad("hdk_attachment_document_v1", { ...a(x), p_ticket_id: id, p_attachment_id: aid }); },
    removeAttachment: (x: HdkActor, id: string, aid: string) => {  return ad("hdk_attachment_remove_v1", { ...a(x), p_ticket_id: id, p_attachment_id: aid }); },
    requestApproval: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.approvalRequest, b); return ad("hdk_approval_request_v1", { ...a(x), p_ticket_id: id, p_reason: n(v.reason), p_expected_version: n(v.expected_version) }); },
    approvals: (x: HdkActor) => {  return ad("hdk_approvals_v1", { ...a(x) }); },
    decideApproval: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.approvalDecision, b); return ad("hdk_approval_decide_v1", { ...a(x), p_approval_id: id, p_decision: n(v.decision), p_reason: n(v.reason) }); },
    refs: (x: HdkActor, id: string) => {  return ad("hdk_refs_v1", { ...a(x), p_ticket_id: id }); },
    addRef: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_ref_add_v1", { ...a(x), p_ticket_id: id, p: parse(s.refAdd, b) }); },
    endRef: (x: HdkActor, id: string) => {  return ad("hdk_ref_end_v1", { ...a(x), p_ref_id: id }); },
    refsFor: (x: HdkActor, b: unknown) => { const v = parse(s.refsForQuery, b); return ad("hdk_refs_for_v1", { ...a(x), p_ref_type: n(v.ref_type), p_ref_id: n(v.ref_id) }); },
    slaOverview: (x: HdkActor, q: unknown) => {  return ad("hdk_sla_overview_v1", { ...a(x), p: parse(s.slaOverviewQuery, q) }); },
    escalations: (x: HdkActor, q: unknown) => {  return ad("hdk_escalations_v1", { ...a(x), p: parse(s.escalationsQuery, q) }); },
    articles: (x: HdkActor, q: unknown) => {  return ad("hdk_articles_v1", { ...a(x), p: parse(s.articlesQuery, q) }); },
    createArticle: (x: HdkActor, b: unknown) => {  return ad("hdk_article_create_v1", { ...a(x), p: parse(s.articleCreate, b) }); },
    suggest: (x: HdkActor, q: unknown) => {  return ad("hdk_kb_suggest_v1", { ...a(x), p: parse(s.suggestQuery, q) }); },
    article: (x: HdkActor, id: string) => {  return ad("hdk_article_get_v1", { ...a(x), p_article_id: id }); },
    updateArticle: (x: HdkActor, id: string, b: unknown) => {  return ad("hdk_article_update_v1", { ...a(x), p_article_id: id, p: parse(s.articleUpdate, b) }); },
    submitArticle: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.expectedVersion, b); return ad("hdk_article_submit_v1", { ...a(x), p_article_id: id, p_expected_version: n(v.expected_version) }); },
    reviewArticle: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.articleReview, b); return ad("hdk_article_review_v1", { ...a(x), p_article_id: id, p_decision: n(v.decision), p_note: n(v.note) }); },
    archiveArticle: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.reasonBody, b); return ad("hdk_article_archive_v1", { ...a(x), p_article_id: id, p_reason: n(v.reason) }); },
    articleFeedback: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.articleFeedback, b); return ad("hdk_article_feedback_v1", { ...a(x), p_article_id: id, p_useful: n(v.useful), p_comment: n(v.comment) }); },
    articleStats: (x: HdkActor, id: string) => {  return ad("hdk_article_stats_v1", { ...a(x), p_article_id: id }); },
    addArticleDoc: (x: HdkActor, id: string, b: unknown) => { const v = parse(s.articleDoc, b); return ad("hdk_article_doc_add_v1", { ...a(x), p_article_id: id, p_document_id: n(v.document_id) }); },
    report: (x: HdkActor, q: unknown) => { const v = parse(s.reportQuery, q); return ad("hdk_report_v1", { ...a(x), p_kind: v.kind, p: without(v, "kind") }); },
    auditTrail: (x: HdkActor, q: unknown) => {  return ad("hdk_audit_v1", { ...a(x), p: parse(s.auditQuery, q) }); },
    sweep: () => rd("hdk_sweep_all_v1", {}),
  };
}
