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
  "certificates:manage", "certificates:approve",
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
  "promotion:read", "promotion:execute",
  "payments:gateway_manage", "payments:pay_own_children", "payments:refund_request", "payments:refund_approve",
  "messaging:participate", "messaging:moderate", "notifications:read", "mis:read", "portal:read",
  "academic_intel:curriculum_manage", "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage", "academic_intel:grading_approve",
  "academic_intel:read_own_children", "academic_intel:read_self",
  "finance:coa_manage", "finance:journal_post", "finance:journal_reverse", "finance:period_close", "finance:statements_read", "finance:reconcile", "finance:revenue_read",
  "finance:budget_manage", "finance:budget_approve", "procurement:indent_create", "procurement:po_approve", "procurement:grn_record", "procurement:invoice_match", "procurement:payment_release", "finance:forecast_read", "finance:anomaly_review",
  "campus_ops:read", "campus_ops:write", "campus_ops:gate", "campus_ops:approve", "campus_ops:self_service", "hr:office", "hr:staff", "hr:approve", "payroll:manage",
  "campus_life:read", "campus_life:record", "campus_life:manage", "campus_life:approve", "chatbot:ask", "ai:orchestrate", "ai:mis_query", "ai:brief", "ai:proposals_review", "ai:knowledge_sync", "ai:governance", "billing:read", "billing:manage", "ops:read", "ops:scan", "ops:alerts_manage", "ops:rules_manage", "transport:read", "transport:manage", "transport:parent_read", "chatbot:admin",
  "desk:submit", "desk:manage", "lost_found:report", "lost_found:manage", "credentials:manage", "credentials:scan", "alumni:manage", "classroom:read", "classroom:manage", "push:subscribe",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Includes the purchasing desk (indents and goods received): admin staff raise and receive, but approve and pay nothing. */
const ALL_MANAGEMENT: readonly Permission[] = [
  "desk:submit", "desk:manage", "lost_found:report", "lost_found:manage", "credentials:manage", "credentials:scan", "alumni:manage", "classroom:read", "classroom:manage", "push:subscribe",
  "campus_ops:read", "campus_ops:write", "campus_ops:gate", "campus_ops:self_service", "hr:office", "hr:staff", "campus_life:read", "campus_life:record", "campus_life:manage", "chatbot:ask", "ai:orchestrate", "ai:mis_query", "ai:brief", "ai:proposals_review", "ai:knowledge_sync", "ops:read", "ops:scan", "ops:alerts_manage", "ops:rules_manage", "transport:read", "transport:manage", "chatbot:admin",
  "procurement:indent_create", "procurement:grn_record",
  "academics:read", "academics:manage", "sis:read", "sis:write", "staff:read", "staff:manage", "invites:manage", "bulk_import:run",
  "admissions:manage", "admissions:enroll", "attendance:mark", "attendance:read", "attendance:override", "staff_attendance:manage", "biometric:manage",
  "calendar:read", "calendar:manage", "announcements:read", "announcements:manage", "certificates:manage",
  "timetable:read", "timetable:manage", "homework:read", "homework:manage", "exams:read", "exams:manage", "exams:marks_read", "exams:marks_enter",
  "report_cards:read", "promotion:read",
  "payments:gateway_manage", "payments:refund_request", "messaging:moderate", "notifications:read", "mis:read", "portal:read",
  "academic_intel:curriculum_manage", "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage",
];

/** Decisions that cannot be undone (issuing a certificate, publishing report cards, promoting a section) are principal-only. */
const PRINCIPAL_ONLY: readonly Permission[] = ["ai:governance", "billing:read", "billing:manage", "certificates:approve", "exams:publish", "promotion:execute", "payments:refund_approve", "finance:period_close", "finance:journal_reverse", "finance:budget_approve", "procurement:po_approve", "procurement:payment_release", "campus_ops:approve", "hr:approve", "campus_life:approve"];
/** Module 9. Locking, reopening, moderation, paper approval, marks exceptions and the results handoff are principal-only; verification is held by staff who are not the original entrant (the database enforces that). */
const EXAM_PRINCIPAL: readonly Permission[] = ["exams:moderate", "exams:lock", "exams:reopen", "exams:results_handoff", "exams:paper_approve", "exams:marks_exception", "exams:eligibility_verify", "exams:eligibility_approve_exception", "exams:question_approve", "exams:answer_key_read", "exams:malpractice_decide", "exams:rubric_approve", "exams:reevaluation_approve", "exams:supplementary_approve", "exams:omr_apply", "exams:board_export_approve", "exams:adapter_manage", "exams:events_process"];
const EXAM_MANAGEMENT: readonly Permission[] = ["exams:marks_verify", "exams:question_bank_read", "exams:question_bank_manage", "exams:invigilation_manage", "exams:registration_manage", "exams:eligibility_configure", "exams:eligibility_request_exception", "exams:admit_card_manage", "exams:admit_card_release", "exams:question_review", "exams:blueprint_manage", "exams:paper_generate", "exams:malpractice_manage", "exams:rubric_manage", "exams:rubric_evaluate", "exams:reevaluation_manage", "exams:supplementary_manage", "exams:omr_manage", "exams:board_export_manage"];
const EXAM_TEACHER: readonly Permission[] = ["exams:marks_verify", "exams:question_bank_read", "exams:question_bank_manage", "exams:invigilate", "exams:eligibility_request_exception", "exams:question_review", "exams:rubric_evaluate"];
/** Finance is for the principal and the accountant only; admin_staff, teachers, parents and students get none of it. */
const FINANCE_DAILY: readonly Permission[] = ["finance:coa_manage", "finance:journal_post", "finance:statements_read", "finance:reconcile", "finance:revenue_read",
  "finance:budget_manage", "procurement:invoice_match", "finance:forecast_read", "finance:anomaly_review", "procurement:indent_create", "procurement:grn_record", "payroll:manage"];
const ALL_MANAGEMENT_P: readonly Permission[] = [...ALL_MANAGEMENT, ...EXAM_MANAGEMENT, ...FINANCE_DAILY, ...PRINCIPAL_ONLY, ...EXAM_PRINCIPAL];


export const RBAC_MATRIX: Readonly<Record<Role, readonly Permission[]>> = {
  super_admin: ALL_MANAGEMENT_P,
  principal: ALL_MANAGEMENT_P,
  admin_staff: [...ALL_MANAGEMENT, ...EXAM_MANAGEMENT],
  trustee: ["academics:read", "sis:read", "staff:read", "attendance:read", "calendar:read", "announcements:read", "timetable:read", "exams:read", "promotion:read", "notifications:read", "mis:read", "campus_ops:self_service", "chatbot:ask", "ai:orchestrate", "ops:read"],
  accountant: ["academics:read", "sis:read", "calendar:read", "announcements:read", "payments:gateway_manage", "payments:refund_request", "notifications:read", "mis:read", ...FINANCE_DAILY,
    "campus_ops:read", "campus_ops:write", "campus_ops:self_service", "hr:staff", "campus_life:read", "campus_life:record", "chatbot:ask", "ai:orchestrate", "ai:mis_query",
    "desk:submit", "lost_found:report", "classroom:read", "push:subscribe"],
  teacher: [
    ...EXAM_TEACHER,
    "academics:read", "sis:read", "attendance:mark", "attendance:read", "calendar:read", "announcements:read", "timetable:read",
    "homework:read", "homework:manage", "exams:read", "exams:marks_read", "exams:marks_enter", "report_cards:read",
    "messaging:participate", "notifications:read", "portal:read",
    "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage", "academic_intel:grading_approve",
    "campus_ops:read", "campus_ops:self_service", "hr:staff", "campus_life:read", "campus_life:record", "chatbot:ask", "ai:orchestrate",
    "desk:submit", "lost_found:report", "credentials:scan", "classroom:read", "classroom:manage", "push:subscribe",
  ],
  parent: ["exams:reevaluation_request_self", "sis:read_own_children", "attendance:read_own_children", "calendar:read", "announcements:read", "timetable:read", "homework:read", "exams:read", "report_cards:read", "payments:pay_own_children", "messaging:participate", "notifications:read", "portal:read", "academic_intel:read_own_children", "campus_ops:self_service", "campus_life:read", "transport:parent_read", "chatbot:ask", "ai:orchestrate", "desk:submit", "lost_found:report", "classroom:read", "push:subscribe"],
  student: ["exams:reevaluation_request_self", "sis:read_self", "attendance:read_self", "calendar:read", "announcements:read", "timetable:read", "homework:read", "homework:submit", "exams:read", "report_cards:read", "notifications:read", "portal:read", "academic_intel:read_self", "campus_ops:self_service", "campus_life:read", "chatbot:ask", "ai:orchestrate", "lost_found:report", "classroom:read", "push:subscribe"],
};

export const isRole = (v: string): v is Role => (ROLES as readonly string[]).includes(v);
export const isPermission = (v: string): v is Permission => (PERMISSIONS as readonly string[]).includes(v);

export function can(role: string, permission: Permission): boolean {
  return isRole(role) && RBAC_MATRIX[role].includes(permission);
}

/** Roles a tenant admin may hand out through an invitation. super_admin and trustee are platform-assigned. */
export const INVITABLE_ROLES = ["principal", "admin_staff", "accountant", "teacher", "parent", "student"] as const;
export type InvitableRole = (typeof INVITABLE_ROLES)[number];

export interface TenantContext { userId: string; tenantId: string; role: Role }

export class PermissionError extends Error {
  readonly status = 403;
  constructor(readonly permission: string) {
    super(`Forbidden: missing permission ${permission}`);
    this.name = "PermissionError";
  }
}

/** Throws unless the caller's role holds the permission. The tenant always comes from the validated session, never the request body. */
export function assertPermission(ctx: Pick<TenantContext, "role">, permission: Permission): void {
  if (!can(ctx.role, permission)) throw new PermissionError(permission);
}

/** True when the role may only see the students it teaches (RLS enforces the same rule for direct database reads). */
export const isTeacherScoped = (role: Role) => role === "teacher";

export interface MembershipRow { tenantId: string; role: string; status: string }

/** Picks the school a request acts on: the one active membership, or the one the caller names and is actually a member of. */
export function pickMembership(memberships: MembershipRow[], requestedTenantId: string | null): MembershipRow | null {
  const active = memberships.filter((m) => m.status === "active" && isRole(m.role));
  if (requestedTenantId) return active.find((m) => m.tenantId === requestedTenantId) ?? null;
  return active.length === 1 ? active[0]! : null;
}
