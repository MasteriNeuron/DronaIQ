import { PLUGIN_KEYS } from "./keys";
import type { DronaPluginManifest } from "./types";
import { isPermission } from "@/lib/auth/rbac";

export class PluginDisabledError extends Error {
  readonly status = 403;
  constructor(readonly pluginKey: string, readonly reason: string) {
    super(`Forbidden: plugin ${pluginKey} is not available (${reason})`);
    this.name = "PluginDisabledError";
  }
}

/**
 * The core plugins: built into the platform. Most need no entitlement row; those with `requires` are sold in plans and need that add-on
 * (the ERP needs school_erp, the intelligence features their own add-on). Dependencies carry it: core.sis depends on core.academics,
 * so every ERP module is locked when school_erp is off. core.rbac and core.billing stay open, so a website-only school can still sign
 * in, invite people and pay.
 */
export const CORE_PLUGINS: readonly DronaPluginManifest[] = [
  { key: "core.rbac", name: "Roles, permissions and invitations", tier: "core", dependencies: [],
    permissions: ["invites:manage", "staff:read", "staff:manage"], emitsEvents: ["invite.created", "invite.accepted", "staff.created"] },
  { key: "core.academics", name: "Academic structure", tier: "core", dependencies: ["core.rbac"], requires: "school_erp",
    permissions: ["academics:read", "academics:manage"], emitsEvents: ["academic_session.activated"] },
  { key: "core.sis", name: "Student information and family graph", tier: "core", dependencies: ["core.rbac", "core.academics"],
    permissions: ["sis:read", "sis:write", "sis:read_own_children", "sis:read_self", "fam:read", "fam:own", "fam:guardian_manage", "fam:link_request", "fam:link_manage", "fam:evidence_review", "fam:access_manage", "fam:household_manage", "fam:emergency_write", "fam:pickup_request", "fam:pickup_manage", "fam:consent_manage", "fam:consent_request", "fam:consent_revoke", "fam:comms_manage", "fam:comm_prefs", "fam:duplicate_manage", "fam:reports_read", "fam:insights_read", "fam:custody_manage", "fam:case_manage", "fam:link_revoke", "fam:settings_manage", "fam:adapter_manage", "fam:merge_approve", "fam:notice_publish"],
    emitsEvents: ["student.enrolled", "family.link.verified", "family.link.revoked", "family.consent.granted", "family.consent.revoked", "family.custody.activated", "family.custody.ended", "family.case.opened", "family.case.resolved", "family.insights.generated"] },
  { key: "core.bulk_import", name: "Bulk CSV import and export", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["bulk_import:run"], emitsEvents: [] },
  { key: "core.admissions_enroll", name: "Admission applications and 1-click enrolment", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["admissions:manage", "admissions:enroll"], emitsEvents: ["student.enrolled"] },
  { key: "core.attendance", name: "Student and staff attendance, biometric bridge", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["attendance:mark", "attendance:read", "attendance:override", "attendance:read_own_children", "attendance:read_self", "staff_attendance:manage", "biometric:manage"],
    emitsEvents: ["attendance.absent_marked"] },
  { key: "core.calendar", name: "Academic calendar and working days", tier: "core", dependencies: ["core.academics"],
    permissions: ["calendar:read", "calendar:manage"], emitsEvents: [] },
  { key: "core.announcements", name: "Circulars and acknowledgements", tier: "core", dependencies: ["core.rbac"], requires: "school_erp",
    permissions: ["announcements:read", "announcements:manage"], emitsEvents: [] },
  { key: "core.certificates", name: "Tamper-evident certificates", tier: "core", dependencies: ["core.sis"],
    permissions: ["certificates:manage", "certificates:approve", "certificates:request", "certificates:clear_fees", "documents:read", "documents:write", "documents:admin", "documents:audit"],
    emitsEvents: [
      "certificate.requested",
      "certificate.review_requested",
      "certificate.clearance_requested",
      "certificate.clearance_completed",
      "certificate.approved",
      "certificate.generated",
      "certificate.signed",
      "certificate.issued",
      "certificate.verified",
      "certificate.cancelled",
      "certificate.reissued",
      "certificate.downloaded",
      "document.expiring",
      "document.expired",
    ] },
  { key: "core.timetable", name: "Timetable and substitutions", tier: "core", dependencies: ["core.academics"],
    permissions: ["timetable:read", "timetable:manage"], emitsEvents: [] },
  { key: "core.homework", name: "Homework and submissions", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["homework:read", "homework:manage", "homework:submit"], emitsEvents: [] },
  { key: "core.exams", name: "Exams, marks and report cards", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["exams:read", "exams:manage", "exams:marks_read", "exams:marks_enter", "exams:publish", "report_cards:read",
      "exams:marks_verify", "exams:marks_exception", "exams:moderate", "exams:lock", "exams:reopen", "exams:results_handoff", "exams:paper_approve",
      "exams:question_bank_read", "exams:question_bank_manage", "exams:invigilate", "exams:invigilation_manage",
      "exams:registration_manage", "exams:eligibility_configure", "exams:eligibility_verify", "exams:eligibility_request_exception", "exams:eligibility_approve_exception", "exams:admit_card_manage", "exams:admit_card_release", "exams:question_review", "exams:question_approve", "exams:answer_key_read", "exams:blueprint_manage", "exams:paper_generate", "exams:malpractice_manage", "exams:malpractice_decide", "exams:rubric_manage", "exams:rubric_evaluate", "exams:rubric_approve", "exams:reevaluation_manage", "exams:reevaluation_approve", "exams:reevaluation_request_self", "exams:supplementary_manage", "exams:supplementary_approve", "exams:omr_manage", "exams:omr_apply", "exams:board_export_manage", "exams:board_export_approve", "exams:adapter_manage", "exams:events_process"],
    emitsEvents: [
      "examination.schedule.published", "examination.schedule.changed", "examination.marks.submitted", "examination.marks.verified",
      "examination.marks.moderated", "examination.marks.locked", "examination.reopened",
      "examination.results.handoff_requested", "examination.results.handoff_completed",
      "examination.seating.published", "examination.seating.changed", "examination.invigilation.assigned",
      "examination.registration.withdrawn", "examination.admit_card.released", "examination.admit_card.reissued",
      "examination.paper.published",
      "examination.attendance.finalised", "examination.incident.reported", "examination.malpractice.opened", "examination.reevaluation.applied", "examination.supplementary.outcome_recorded", "examination.board_export.frozen",
    ] },
  { key: "core.results", name: "Official results and versioned report cards", tier: "core", dependencies: ["core.academics", "core.sis", "core.exams"],
    permissions: ["results:configure", "results:process", "results:submit", "results:moderate", "results:approve", "results:publish", "report_cards:read"],
    emitsEvents: [
      "result.calculated",
      "result.submitted_for_moderation",
      "result.approved",
      "result.published",
      "result.amended",
      "report_card.generated",
      "report_card.reissued",
    ] },
  { key: "core.promotion", name: "Session promotion", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["promotion:read", "promotion:execute"], emitsEvents: ["promotion.executed"] },
  { key: "core.payments_refunds", name: "Payment gateway and refunds", tier: "core", dependencies: ["core.sis"],
    permissions: ["payments:gateway_manage", "payments:pay_own_children", "payments:refund_request", "payments:refund_approve"], emitsEvents: ["payment.captured"] },
  { key: "core.fees", name: "Fees, demands, concessions and collections", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["fees:read", "fees:manage", "fees:collect", "fees:approve", "fees:reconcile", "fees:read_own"],
    emitsEvents: ["fee.demand.generated", "fee.payment.received", "fee.payment.reversed", "fee.waiver.applied", "fee.adjustment.applied", "fee.reconciliation.completed", "fee.overdue"] },
  { key: "core.messaging", name: "Parent-teacher messaging and notifications", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["messaging:participate", "messaging:moderate", "notifications:read"], emitsEvents: [] },
  { key: "core.mis_reports", name: "School MIS and financial reports", tier: "core", dependencies: ["core.sis", "core.academics"],
    permissions: ["mis:read"], emitsEvents: [] },
  { key: "core.academic_intelligence", name: "Academic intelligence engine", tier: "core", dependencies: ["core.academics", "core.sis", "core.exams", "core.homework"], requires: "academic_intelligence",
    permissions: ["academic_intel:curriculum_manage", "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage", "academic_intel:grading_approve", "academic_intel:read_own_children", "academic_intel:read_self"],
    emitsEvents: [] },
  { key: "core.accounting", name: "Double-entry accounting", tier: "core", dependencies: ["core.payments_refunds"],
    permissions: ["finance:coa_manage", "finance:journal_post", "finance:journal_reverse", "finance:period_close", "finance:statements_read", "finance:revenue_read"], emitsEvents: [] },
  { key: "core.reconciliation", name: "Bank and gateway reconciliation", tier: "core", dependencies: ["core.payments_refunds", "core.accounting"],
    permissions: ["finance:reconcile"], emitsEvents: [] },
  { key: "core.budgets", name: "Budget control and commitments", tier: "core", dependencies: ["core.accounting"],
    permissions: ["finance:budget_manage", "finance:budget_approve"], emitsEvents: [] },
  { key: "core.procurement", name: "Source-to-pay procurement", tier: "core", dependencies: ["core.accounting", "core.budgets"],
    permissions: ["procurement:indent_create", "procurement:po_approve", "procurement:grn_record", "procurement:invoice_match", "procurement:payment_release"], emitsEvents: [] },
  { key: "core.financial_intelligence", name: "Cash-flow forecasting and financial risk review", tier: "core", dependencies: ["core.accounting"], requires: "finance_intelligence",
    permissions: ["finance:forecast_read", "finance:anomaly_review"], emitsEvents: [] },
  { key: "core.campus_ops", name: "Gate, inventory and asset operations", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["campus_ops:read", "campus_ops:write", "campus_ops:gate", "campus_ops:approve", "campus_ops:self_service"], emitsEvents: [] },
  { key: "core.hr", name: "Leave, recruitment and payroll", tier: "core", dependencies: ["core.academics"],
    permissions: ["hr:office", "hr:staff", "hr:approve", "payroll:manage",
      "rec:read", "rec:plan_manage", "rec:requisition_manage", "rec:posting_manage", "rec:candidate_manage", "rec:candidate_pii", "rec:screen", "rec:interview_manage", "rec:interview_score", "rec:assessment_manage", "rec:offer_manage", "rec:verification_manage", "rec:joining_manage", "rec:talent_manage", "rec:reports_read", "rec:cost_manage", "rec:comms_manage", "rec:template_manage", "rec:plan_approve", "rec:requisition_approve", "rec:template_approve", "rec:offer_approve", "rec:handoff_approve", "rec:adapter_manage", "rec:retention_run"],
    emitsEvents: ["recruitment.requisition.approved", "recruitment.posting.published", "recruitment.application.submitted", "recruitment.interview.scheduled", "recruitment.interview.rescheduled", "recruitment.interview.cancelled", "recruitment.offer.released", "recruitment.offer.accepted", "recruitment.handoff.approved", "recruitment.candidate.hired"] },
  { key: "core.campus_life", name: "Welfare, library, houses and activities", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["campus_life:read", "campus_life:record", "campus_life:manage", "campus_life:approve"], emitsEvents: [] },
  { key: "core.chatbot", name: "School AI companion", tier: "core", dependencies: ["core.academics", "core.sis"],
    permissions: ["chatbot:ask", "chatbot:admin"], emitsEvents: [] },
  { key: "core.ai_orchestrator", name: "Institutional AI orchestration", tier: "core", dependencies: ["core.chatbot"], requires: "ai_suite",
    permissions: ["ai:orchestrate", "ai:mis_query", "ai:brief", "ai:proposals_review", "ai:knowledge_sync", "ai:governance"], emitsEvents: [] },
  { key: "core.billing", name: "DronaIQ subscription billing", tier: "core", dependencies: [],
    permissions: ["billing:read", "billing:manage"], emitsEvents: [] },
  { key: "core.ops_intelligence", name: "Campus operational intelligence", tier: "core", dependencies: ["core.campus_ops"], requires: "ops_intelligence",
    permissions: ["ops:read", "ops:scan", "ops:alerts_manage", "ops:rules_manage"], emitsEvents: [] },
  { key: "core.portals", name: "Role portal summaries", tier: "core", dependencies: ["core.sis", "core.academics"],
    permissions: ["portal:read"], emitsEvents: [] },
  // Campuses inside one school, campus-scoped roles, and trust (group) reporting. No entitlement: a school with one campus never notices it.
  { key: "core.multicampus", name: "Campuses and trust groups", tier: "core", dependencies: ["core.rbac"],
    permissions: ["campus:read", "campus:request", "campus:manage", "campus:approve"], emitsEvents: ["campus.created", "campus.status_changed", "campus.staff_reassigned", "campus.student_transferred"] },
];

const ADDONS: readonly DronaPluginManifest[] = PLUGIN_KEYS.map((key) => ({
  key, name: key, tier: "addon" as const, dependencies: [], permissions: [], emitsEvents: [],
}));

export type IsEntitled = (tenantId: string, pluginKey: string) => Promise<void>;

export function createPluginRegistry(opts: { requireEntitlement: IsEntitled; manifests?: readonly DronaPluginManifest[] }) {
  const manifests = new Map<string, DronaPluginManifest>();
  const register = (m: DronaPluginManifest) => {
    if (manifests.has(m.key)) throw new Error(`plugin ${m.key} is already registered`);
    for (const p of m.permissions) if (!isPermission(p)) throw new Error(`plugin ${m.key} declares unknown permission ${p}`);
    manifests.set(m.key, m);
  };
  for (const m of opts.manifests ?? [...CORE_PLUGINS, ...ADDONS]) register(m);
  for (const m of manifests.values()) for (const d of m.dependencies) if (!manifests.has(d)) throw new Error(`plugin ${m.key} depends on unknown plugin ${d}`);
  for (const m of manifests.values()) if (m.requires && manifests.get(m.requires)?.tier !== "addon") throw new Error(`plugin ${m.key} requires ${m.requires}, which is not an add-on`);

  async function assertPluginEnabled(tenantId: string, pluginKey: string): Promise<void> {
    const m = manifests.get(pluginKey);
    if (!m) throw new PluginDisabledError(pluginKey, "unknown_plugin");
    // Dependencies first, so a disabled add-on can never be reached through a plugin that needs it.
    for (const d of m.dependencies) await assertPluginEnabled(tenantId, d);
    // a core plugin is open unless it is sold in a plan; an add-on is its own entitlement
    const entitlement = m.tier === "core" ? m.requires : pluginKey;
    if (!entitlement) return;
    try {
      await opts.requireEntitlement(tenantId, entitlement);
    } catch (e) {
      throw new PluginDisabledError(pluginKey, e instanceof Error ? e.message : "not_entitled");
    }
  }

  return { register, get: (k: string) => manifests.get(k), list: () => [...manifests.values()], assertPluginEnabled };
}

/** Default registry: add-ons are checked against `tenant_entitlements` (the entitlement guard is loaded lazily, server-side only). */
export const pluginRegistry = createPluginRegistry({
  async requireEntitlement(tenantId, pluginKey) {
    const { requirePlugin } = await import("@/lib/entitlements");
    await requirePlugin(tenantId, pluginKey as (typeof PLUGIN_KEYS)[number]);
  },
});

export const assertPluginEnabled = pluginRegistry.assertPluginEnabled;
