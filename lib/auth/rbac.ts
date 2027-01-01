/**
 * Typed RBAC matrix for the school ERP. One role per membership, resolved server-side from `tenant_memberships`.
 * Roles that already existed (super_admin, trustee, principal, admin_staff, teacher, parent) keep working;
 * `accountant` and `student` are new in migration 021.
 */
export const ROLES = ["super_admin", "trustee", "principal", "admin_staff", "accountant", "teacher", "parent", "student"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "academics:read", "academics:manage",
  "sis:read", "sis:write", "sis:read_own_children", "sis:read_self",
  "staff:read", "staff:manage",
  "invites:manage",
  "bulk_import:run",
  "admissions:manage", "admissions:enroll",
  "attendance:mark", "attendance:read", "attendance:override", "attendance:read_own_children", "attendance:read_self",
  "staff_attendance:manage", "biometric:manage",
  "calendar:read", "calendar:manage",
  "announcements:read", "announcements:manage",
  "certificates:manage", "certificates:approve", "certificates:request", "certificates:clear_fees",
  "documents:read", "documents:write", "documents:admin", "documents:audit",
  "timetable:read", "timetable:manage",
  "homework:read", "homework:manage", "homework:submit",
  "exams:read", "exams:manage", "exams:marks_read", "exams:marks_enter", "exams:publish",
  "exams:marks_verify", "exams:marks_exception", "exams:moderate", "exams:lock", "exams:reopen", "exams:results_handoff", "exams:paper_approve",
  "exams:question_bank_read", "exams:question_bank_manage", "exams:invigilate", "exams:invigilation_manage",
  "exams:registration_manage", "exams:eligibility_configure", "exams:eligibility_verify", "exams:eligibility_request_exception", "exams:eligibility_approve_exception", "exams:admit_card_manage", "exams:admit_card_release",
  "exams:question_review", "exams:question_approve", "exams:answer_key_read", "exams:blueprint_manage", "exams:paper_generate",
  "exams:malpractice_manage", "exams:malpractice_decide", "exams:rubric_manage", "exams:rubric_evaluate", "exams:rubric_approve", "exams:reevaluation_manage", "exams:reevaluation_approve", "exams:reevaluation_request_self",
  "exams:supplementary_manage", "exams:supplementary_approve", "exams:omr_manage", "exams:omr_apply", "exams:board_export_manage", "exams:board_export_approve", "exams:adapter_manage", "exams:events_process",
  "report_cards:read",
  "results:configure", "results:process", "results:submit", "results:moderate", "results:approve", "results:publish",
  "promotion:read", "promotion:execute",
  "payments:gateway_manage", "payments:pay_own_children", "payments:refund_request", "payments:refund_approve",
  "fees:read", "fees:manage", "fees:collect", "fees:approve", "fees:reconcile", "fees:read_own",
  "messaging:participate", "messaging:moderate", "notifications:read", "mis:read", "portal:read",
  "academic_intel:curriculum_manage", "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage", "academic_intel:grading_approve",
  "academic_intel:read_own_children", "academic_intel:read_self",
  "finance:coa_manage", "finance:journal_post", "finance:journal_reverse", "finance:period_close", "finance:statements_read", "finance:reconcile", "finance:revenue_read",
  "finance:budget_manage", "finance:budget_approve", "procurement:indent_create", "procurement:po_approve", "procurement:grn_record", "procurement:invoice_match", "procurement:payment_release", "finance:forecast_read", "finance:anomaly_review",
  "campus_ops:read", "campus_ops:write", "campus_ops:gate", "campus_ops:approve", "campus_ops:self_service", "hr:office", "hr:staff", "hr:approve", "payroll:manage",
  "campus_life:read", "campus_life:record", "campus_life:manage", "campus_life:register", "campus_life:checkin", "campus_life:approve", "chatbot:ask", "ai:orchestrate", "ai:mis_query", "ai:brief", "ai:proposals_review", "ai:knowledge_sync", "ai:governance", "billing:read", "billing:manage", "ops:read", "ops:scan", "ops:alerts_manage", "ops:rules_manage", "transport:read", "transport:manage", "transport:parent_read", "chatbot:admin",
  "desk:submit", "desk:manage", "lost_found:report", "lost_found:manage", "credentials:manage", "credentials:scan", "alumni:manage", "classroom:read", "classroom:manage", "push:subscribe",
  // The school admin console (/admin). These were a second list ("capabilities") in lib/admin/roles.ts; one engine now.
  "console:pulse.view", "console:attendance.view", "console:people.view", "console:fees.view", "console:fees.write", "console:crm.view", "console:crm.write",
  "console:cbse.view", "console:cbse.write", "console:dpdp.view", "console:dpdp.write", "console:dpdp.breach",
  "console:integrations.view", "console:integrations.manage", "console:transport.manage", "console:website.manage", "console:roles.manage", "console:support.use",
  // Student details forms (migration 056): class teachers verify; approving needs admissions:enroll.
  "student_intake:verify",
  "comms:manage", "comms:emergency", "comms:emergency_approve",
  "fam:read", "fam:own", "fam:guardian_manage", "fam:link_request", "fam:link_manage", "fam:evidence_review", "fam:access_manage", "fam:household_manage", "fam:emergency_write", "fam:pickup_request", "fam:pickup_manage", "fam:consent_manage", "fam:consent_request", "fam:consent_revoke", "fam:comms_manage", "fam:comm_prefs", "fam:duplicate_manage", "fam:reports_read", "fam:insights_read", "fam:custody_manage", "fam:case_manage", "fam:link_revoke", "fam:settings_manage", "fam:adapter_manage", "fam:merge_approve", "fam:notice_publish",
  // Module 28 (campuses). read: reports and lists; request: ask for a transfer or reassignment; manage and approve: principal only.
  "campus:read", "campus:request", "campus:manage", "campus:approve",
  "rec:read", "rec:plan_manage", "rec:requisition_manage", "rec:posting_manage", "rec:candidate_manage", "rec:candidate_pii", "rec:screen", "rec:interview_manage", "rec:interview_score", "rec:assessment_manage", "rec:offer_manage", "rec:verification_manage", "rec:joining_manage", "rec:talent_manage", "rec:reports_read", "rec:cost_manage", "rec:comms_manage", "rec:template_manage", "rec:plan_approve", "rec:requisition_approve", "rec:template_approve", "rec:offer_approve", "rec:handoff_approve", "rec:adapter_manage", "rec:retention_run",
  // Governance and workflows (migration 061, docs/architecture/authz-v2.md). Deciding is always someone else's job:
  // the database refuses the requester and the person a request is about.
  "workflows:request", "approvals:read", "approvals:decide",
  "access:grant", "roles:assign_extra", "org:manage",
  "transfers:request", "transfers:approve", "guardians:verify_request", "guardians:verify",
  "substitutes:assign", "leave:approve", "payroll:approve", "promotion:request",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Includes the purchasing desk (indents and goods received): admin staff raise and receive, but approve and pay nothing. */
const ALL_MANAGEMENT: readonly Permission[] = [
  "rec:read", "rec:plan_manage", "rec:requisition_manage", "rec:posting_manage", "rec:candidate_manage", "rec:candidate_pii", "rec:screen", "rec:interview_manage", "rec:interview_score", "rec:assessment_manage", "rec:offer_manage", "rec:verification_manage", "rec:joining_manage", "rec:talent_manage", "rec:reports_read", "rec:cost_manage", "rec:comms_manage", "rec:template_manage",
  "fees:read", "fees:collect",
  "comms:manage", "comms:emergency",
  "fam:read", "fam:own", "fam:guardian_manage", "fam:link_request", "fam:link_manage", "fam:evidence_review", "fam:access_manage", "fam:household_manage", "fam:emergency_write", "fam:pickup_request", "fam:pickup_manage", "fam:consent_manage", "fam:consent_request", "fam:consent_revoke", "fam:comms_manage", "fam:comm_prefs", "fam:duplicate_manage", "fam:reports_read", "fam:insights_read",
  "desk:submit", "desk:manage", "lost_found:report", "lost_found:manage", "credentials:manage", "credentials:scan", "alumni:manage", "classroom:read", "classroom:manage", "push:subscribe",
  "campus_ops:read", "campus_ops:write", "campus_ops:gate", "campus_ops:self_service", "hr:office", "hr:staff", "campus_life:read", "campus_life:record", "campus_life:manage", "campus_life:register", "campus_life:checkin", "chatbot:ask", "ai:orchestrate", "ai:mis_query", "ai:brief", "ai:proposals_review", "ai:knowledge_sync", "ops:read", "ops:scan", "ops:alerts_manage", "ops:rules_manage", "transport:read", "transport:manage", "chatbot:admin",
  "procurement:indent_create", "procurement:grn_record", "campus:read", "campus:request",
  "academics:read", "academics:manage", "sis:read", "sis:write", "staff:read", "staff:manage", "invites:manage", "bulk_import:run",
  "admissions:manage", "admissions:enroll", "attendance:mark", "attendance:read", "attendance:override", "staff_attendance:manage", "biometric:manage",
  "calendar:read", "calendar:manage", "announcements:read", "announcements:manage", "certificates:manage", "certificates:request", "documents:read", "documents:write", "documents:admin",
  "timetable:read", "timetable:manage", "homework:read", "homework:manage", "exams:read", "exams:manage", "exams:marks_read", "exams:marks_enter",
  "report_cards:read",
  "results:process", "results:submit", "results:moderate", "promotion:read",
  "payments:gateway_manage", "payments:refund_request", "messaging:moderate", "notifications:read", "mis:read", "portal:read",
  "academic_intel:curriculum_manage", "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage",
];

/** Decisions that cannot be undone (issuing a certificate, publishing report cards, promoting a section) are principal-only. */
const PRINCIPAL_ONLY: readonly Permission[] = ["ai:governance", "billing:read", "billing:manage", "certificates:approve", "certificates:clear_fees", "documents:audit", "comms:emergency_approve", "exams:publish", "promotion:execute", "payments:refund_approve", "finance:period_close", "finance:journal_reverse", "finance:budget_approve", "procurement:po_approve", "procurement:payment_release", "campus_ops:approve", "hr:approve", "campus_life:approve", "fam:adapter_manage", "fam:case_manage", "fam:custody_manage", "fam:link_revoke", "fam:merge_approve", "fam:notice_publish", "fam:settings_manage", "campus:manage", "campus:approve", "results:configure", "results:approve", "results:publish", "fees:approve", "rec:plan_approve", "rec:requisition_approve", "rec:template_approve", "rec:offer_approve", "rec:handoff_approve", "rec:adapter_manage", "rec:retention_run"];
/** Module 9. Locking, reopening, moderation, paper approval, marks exceptions and the results handoff are principal-only. Marks verification belongs to the principal and the exam controller only (EXAM_MANAGEMENT, narrowed by designation), and the database never lets anyone verify marks they entered or changed. */
const EXAM_PRINCIPAL: readonly Permission[] = ["exams:moderate", "exams:lock", "exams:reopen", "exams:results_handoff", "exams:paper_approve", "exams:marks_exception", "exams:eligibility_verify", "exams:eligibility_approve_exception", "exams:question_approve", "exams:answer_key_read", "exams:malpractice_decide", "exams:rubric_approve", "exams:reevaluation_approve", "exams:supplementary_approve", "exams:omr_apply", "exams:board_export_approve", "exams:adapter_manage", "exams:events_process"];
const EXAM_MANAGEMENT: readonly Permission[] = ["exams:marks_verify", "exams:question_bank_read", "exams:question_bank_manage", "exams:invigilation_manage", "exams:registration_manage", "exams:eligibility_configure", "exams:eligibility_request_exception", "exams:admit_card_manage", "exams:admit_card_release", "exams:question_review", "exams:blueprint_manage", "exams:paper_generate", "exams:malpractice_manage", "exams:rubric_manage", "exams:rubric_evaluate", "exams:reevaluation_manage", "exams:supplementary_manage", "exams:omr_manage", "exams:board_export_manage"];
const EXAM_TEACHER: readonly Permission[] = ["exams:question_bank_read", "exams:question_bank_manage", "exams:invigilate", "exams:eligibility_request_exception", "exams:question_review", "exams:rubric_evaluate"];
/** Finance is for the principal and the accountant only; admin_staff, teachers, parents and students get none of it. */
const FINANCE_DAILY: readonly Permission[] = ["fees:read", "fees:manage", "fees:collect", "fees:reconcile", "finance:coa_manage", "finance:journal_post", "finance:statements_read", "finance:reconcile", "finance:revenue_read",
  "finance:budget_manage", "procurement:invoice_match", "finance:forecast_read", "finance:anomaly_review", "procurement:indent_create", "procurement:grn_record", "payroll:manage"];
// A Set keeps a permission that two lists both grant from appearing twice (the IAM roles page keys its rows by permission).
const ALL_MANAGEMENT_P: readonly Permission[] = [...new Set<Permission>([...ALL_MANAGEMENT, ...EXAM_MANAGEMENT, ...FINANCE_DAILY, ...PRINCIPAL_ONLY, ...EXAM_PRINCIPAL])];


/** Console grants, exactly as lib/admin/roles.ts had them before the merge (tests/rbac-catalog.test.ts pins them). */
const CONSOLE_ALL = PERMISSIONS.filter((p) => p.startsWith("console:"));
const CONSOLE_VIEW = CONSOLE_ALL.filter((p) => p.endsWith(".view"));
const CONSOLE_ADMIN_STAFF: Permission[] = ["console:pulse.view", "console:attendance.view", "console:people.view", "console:fees.view", "console:fees.write", "console:crm.view", "console:crm.write",
  "console:cbse.view", "console:cbse.write", "console:dpdp.view", "console:dpdp.write", "console:integrations.view", "console:transport.manage", "console:website.manage", "console:support.use"];
const CONSOLE_ACCOUNTANT: Permission[] = ["console:pulse.view", "console:attendance.view", "console:fees.view", "console:fees.write", "console:integrations.view", "console:support.use"];

/** Workflow grants (step 6). Raising requests is for staff; deciding is for the principal unless a grant delegates it. */
export const WORKFLOW_GRANTS: Readonly<Record<Role, readonly Permission[]>> = {
  super_admin: ["workflows:request", "approvals:read", "approvals:decide", "access:grant", "roles:assign_extra", "org:manage", "transfers:request", "transfers:approve", "guardians:verify_request", "guardians:verify", "substitutes:assign", "leave:approve", "payroll:approve", "promotion:request"],
  principal: ["workflows:request", "approvals:read", "approvals:decide", "access:grant", "roles:assign_extra", "org:manage", "transfers:request", "transfers:approve", "guardians:verify_request", "guardians:verify", "substitutes:assign", "leave:approve", "payroll:approve", "promotion:request"],
  admin_staff: ["workflows:request", "approvals:read", "transfers:request", "guardians:verify_request", "guardians:verify", "substitutes:assign", "promotion:request"],
  accountant: ["workflows:request"],
  teacher: ["workflows:request", "transfers:request", "guardians:verify_request", "promotion:request"],
  trustee: ["approvals:read"],
  parent: [],
  student: [],
};

export const RBAC_MATRIX: Readonly<Record<Role, readonly Permission[]>> = {
  super_admin: [...ALL_MANAGEMENT_P, ...CONSOLE_ALL, "student_intake:verify", ...WORKFLOW_GRANTS.super_admin],
  principal: [...ALL_MANAGEMENT_P, ...CONSOLE_ALL, "student_intake:verify", ...WORKFLOW_GRANTS.principal],
  admin_staff: [...ALL_MANAGEMENT, ...CONSOLE_ADMIN_STAFF, "student_intake:verify", ...EXAM_MANAGEMENT, ...WORKFLOW_GRANTS.admin_staff],
  trustee: [...WORKFLOW_GRANTS.trustee, ...CONSOLE_VIEW, "academics:read", "sis:read", "staff:read", "attendance:read", "calendar:read", "announcements:read", "timetable:read", "exams:read", "promotion:read", "notifications:read", "mis:read", "campus_ops:self_service", "chatbot:ask", "ai:orchestrate", "ops:read", "campus:read", "fees:read"],
  accountant: [...WORKFLOW_GRANTS.accountant, ...CONSOLE_ACCOUNTANT, "academics:read", "sis:read", "calendar:read", "announcements:read", "payments:gateway_manage", "payments:refund_request", "notifications:read", "mis:read", "certificates:clear_fees", "certificates:request", "documents:read", "documents:write", ...FINANCE_DAILY,
    "campus_ops:read", "campus_ops:write", "campus_ops:self_service", "hr:staff", "campus_life:read", "campus_life:record", "chatbot:ask", "ai:orchestrate", "ai:mis_query", "campus:read",
    "desk:submit", "lost_found:report", "classroom:read", "push:subscribe"],
  teacher: [...WORKFLOW_GRANTS.teacher,
    ...EXAM_TEACHER,
    "rec:interview_score",
    "console:attendance.view", "student_intake:verify", "academics:read", "sis:read", "attendance:mark", "attendance:read", "calendar:read", "announcements:read", "timetable:read",
    "homework:read", "homework:manage", "exams:read", "exams:marks_read", "exams:marks_enter", "report_cards:read", "results:submit", "results:moderate",
    "messaging:participate", "notifications:read", "portal:read",
    "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage", "academic_intel:grading_approve",
    "campus_ops:read", "campus_ops:self_service", "hr:staff", "campus_life:read", "campus_life:record", "campus_life:register", "campus_life:checkin", "chatbot:ask", "ai:orchestrate",
    "desk:submit", "lost_found:report", "credentials:scan", "classroom:read", "classroom:manage", "push:subscribe", "certificates:request", "documents:read", "fam:consent_request",
  ],
  parent: ["sis:read_own_children", "attendance:read_own_children", "calendar:read", "announcements:read", "timetable:read", "homework:read", "exams:read", "report_cards:read", "payments:pay_own_children", "messaging:participate", "notifications:read", "portal:read", "academic_intel:read_own_children", "campus_ops:self_service", "campus_life:read", "transport:parent_read", "chatbot:ask", "ai:orchestrate", "desk:submit", "lost_found:report", "classroom:read", "push:subscribe", "documents:read", "documents:write", "certificates:request", "fam:own", "fam:link_request", "fam:emergency_write", "fam:pickup_request", "fam:consent_revoke", "fam:comm_prefs", "exams:reevaluation_request_self", "fees:read_own", "campus_life:register"],
  student: ["sis:read_self", "attendance:read_self", "calendar:read", "announcements:read", "timetable:read", "homework:read", "homework:submit", "exams:read", "report_cards:read", "notifications:read", "portal:read", "academic_intel:read_self", "campus_ops:self_service", "campus_life:read", "chatbot:ask", "ai:orchestrate", "lost_found:report", "classroom:read", "push:subscribe", "documents:read", "documents:write", "certificates:request", "exams:reevaluation_request_self", "fees:read_own", "campus_life:register"],
};

export const isRole = (v: string): v is Role => (ROLES as readonly string[]).includes(v);
export const isPermission = (v: string): v is Permission => (PERMISSIONS as readonly string[]).includes(v);

export function can(role: string, permission: Permission): boolean {
  return isRole(role) && RBAC_MATRIX[role].includes(permission);
}

/** Roles a tenant admin may hand out through an invitation. super_admin and trustee are platform-assigned. */
export const INVITABLE_ROLES = ["principal", "admin_staff", "accountant", "teacher", "parent", "student"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export interface TenantContext {
  userId: string; tenantId: string; role: Role;
  /** Optional designation from lib/auth/roleCatalog.ts (vice_principal, librarian...): it can only narrow `role`. */
  designation?: string | null;
}

export class PermissionError extends Error {
  readonly status = 403;
  constructor(readonly permission: string) {
    super(`Forbidden: missing permission ${permission}`);
    this.name = "PermissionError";
  }
}

/** Throws unless the caller's role holds the permission. The tenant always comes from the validated session, never the request body. */
export function assertPermission(ctx: Pick<TenantContext, "role" | "designation">, permission: Permission): void {
  if (!canAs(ctx, permission)) throw new PermissionError(permission);
}

/** `can` for a membership: the base role's grant AND, when set, the designation's narrower set. */
export function canAs(ctx: Pick<TenantContext, "role" | "designation">, permission: Permission): boolean {
  if (!can(ctx.role, permission)) return false;
  return ctx.designation ? designationHook.allows(ctx.role as Role, ctx.designation, permission) : true;
}

/** Filled by lib/auth/roleCatalog.ts (kept as a hook so the catalogue can import this file without a cycle). */
export const designationHook: { allows(base: Role, designation: string, p: Permission): boolean } = { allows: () => true };

/** True when the role may only see the students it teaches (RLS enforces the same rule for direct database reads). */
export const isTeacherScoped = (role: Role) => role === "teacher";

export interface MembershipRow { id?: string; tenantId: string; role: string; status: string; designation?: string | null }

/** Picks the school a request acts on: the one active membership, or the one the caller names and is actually a member of. */
export function pickMembership(memberships: MembershipRow[], requestedTenantId: string | null): MembershipRow | null {
  const active = memberships.filter((m) => m.status === "active" && isRole(m.role));
  if (requestedTenantId) return active.find((m) => m.tenantId === requestedTenantId) ?? null;
  return active.length === 1 ? active[0]! : null;
}
