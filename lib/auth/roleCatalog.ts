import { RBAC_MATRIX, designationHook, type Permission, type Role } from "./rbac";

/**
 * The complete role catalogue (step 1 of docs/architecture/rbac-audit-and-plan.md).
 *
 * Every school role is a "designation" on top of one of the 8 BASE roles that the database knows
 * (`tenant_memberships.role`, checked by RLS). A designation can only NARROW its base role: its permissions are always
 * a subset of the base role's, so the application never allows more than the database does, and adding a designation
 * never needs an RLS change. A membership without a designation keeps exactly the rights it has today.
 *
 * Group and platform roles are listed here so the hierarchy is complete, but they are not assignable yet (steps 3-4).
 */

export type Tier = "platform" | "group" | "school" | "department" | "teaching" | "non_teaching" | "community";
/** How far a role reaches inside its school. Enforced today for teachers (their own sections); stored for the rest. */
export type Scope = "own" | "assigned_students" | "class" | "department" | "campus" | "school" | "group" | "platform";

export interface RoleDef {
  key: string;
  label: string;
  tier: Tier;
  /** The database role this designation sits on; null = not a school membership (group or platform, later steps). */
  base: Role | null;
  scope: Scope;
  /** "all" keeps every permission of the base role (minus `drop`); a list keeps only those that the base role has. */
  keep: "all" | readonly Permission[];
  drop?: readonly Permission[];
  /** May a school (principal or school admin) hand this out? Platform-assigned roles say false. */
  assignable: boolean;
  note?: string;
}

// Permission groups, used to describe each designation compactly.
const DAY: Permission[] = ["workflows:request", "calendar:read", "announcements:read", "notifications:read", "push:subscribe", "chatbot:ask", "ai:orchestrate", "desk:submit", "lost_found:report", "campus_ops:self_service", "hr:staff", "console:attendance.view"];
const ACADEMIC: Permission[] = ["academics:read", "academics:manage", "timetable:read", "timetable:manage", "homework:read", "homework:manage", "exams:read", "exams:manage", "exams:marks_read",
  "report_cards:read", "promotion:read", "attendance:read", "academic_intel:curriculum_manage", "academic_intel:evidence_write", "academic_intel:read", "academic_intel:interventions_manage",
  "classroom:read", "classroom:manage", "sis:read", "staff:read", "mis:read", "console:pulse.view", "console:attendance.view", "console:people.view",
  "substitutes:assign", "promotion:request", "transfers:request", "approvals:read"];
const FRONT: Permission[] = ["guardians:verify_request", "admissions:manage", "sis:read", "console:crm.view", "console:crm.write", "lost_found:manage", "campus_ops:gate", "campus_ops:read"];
const MONEY: Permission[] = ["payments:gateway_manage", "payments:refund_request", "finance:revenue_read", "console:fees.view", "console:fees.write", "console:pulse.view"];
const PRINCIPAL_FINAL: Permission[] = ["billing:manage", "finance:period_close", "finance:journal_reverse", "procurement:payment_release", "ai:governance", "campus:manage", "campus:approve"];

export const ROLE_CATALOG: readonly RoleDef[] = [
  // Platform (step 3: platform_admins gets a role; today every platform admin is one flat tier)
  { key: "head_commander", label: "Head commander", tier: "platform", base: null, scope: "platform", keep: [], assignable: false, note: "Owner of the platform; break-glass only" },
  { key: "platform_super_admin", label: "DronaIQ super admin", tier: "platform", base: null, scope: "platform", keep: [], assignable: false },
  { key: "platform_admin", label: "Platform admin", tier: "platform", base: null, scope: "platform", keep: [], assignable: false },
  { key: "technical_admin", label: "Technical admin", tier: "platform", base: null, scope: "platform", keep: [], assignable: false },
  { key: "security_admin", label: "Security admin", tier: "platform", base: null, scope: "platform", keep: [], assignable: false },
  { key: "support_agent", label: "Support", tier: "platform", base: null, scope: "platform", keep: [], assignable: false, note: "Time-boxed, audited access to one school" },
  { key: "billing_admin", label: "Billing admin", tier: "platform", base: null, scope: "platform", keep: [], assignable: false },
  { key: "auditor", label: "Auditor", tier: "platform", base: null, scope: "platform", keep: [], assignable: false, note: "Read-only, every action logged" },

  // Education group or trust (step 4)
  ...(["group_owner:Group owner", "chairman:Chairman or trustee", "group_ceo:CEO", "group_admin:Group admin", "academic_director:Academic director", "finance_controller:Finance controller",
    "hr_director:HR director", "group_it_admin:Group IT admin", "regional_director:Regional director", "cluster_admin:Cluster admin"] as const).map((s): RoleDef => {
    const [key, label] = s.split(":") as [string, string];
    return { key, label, tier: "group", base: null, scope: "group", keep: [], assignable: false };
  }),

  // School leadership
  { key: "super_admin", label: "School super admin", tier: "school", base: "super_admin", scope: "school", keep: "all", assignable: false, note: "Set up by DronaIQ when the school is created" },
  { key: "school_owner", label: "School owner", tier: "school", base: "trustee", scope: "school", keep: "all", assignable: false },
  { key: "trustee", label: "Trustee representative", tier: "school", base: "trustee", scope: "school", keep: "all", assignable: false },
  { key: "school_admin", label: "School admin", tier: "school", base: "principal", scope: "school", keep: "all", assignable: false },
  { key: "principal", label: "Principal", tier: "school", base: "principal", scope: "school", keep: "all", assignable: true },
  { key: "vice_principal", label: "Vice principal", tier: "school", base: "principal", scope: "school", keep: "all", drop: [...PRINCIPAL_FINAL, "console:roles.manage", "access:grant", "roles:assign_extra", "payroll:approve", "org:manage"], assignable: true, note: "Everything the principal does except closing the books, releasing payments, billing, AI governance and handing out roles" },
  { key: "academic_head", label: "Academic head", tier: "school", base: "admin_staff", scope: "school", keep: [...DAY, ...ACADEMIC], assignable: true },
  { key: "operations_manager", label: "Operations manager", tier: "school", base: "admin_staff", scope: "school", assignable: true,
    keep: [...DAY, "campus_ops:read", "campus_ops:write", "campus_ops:gate", "ops:read", "ops:scan", "ops:alerts_manage", "ops:rules_manage", "transport:read", "transport:manage", "lost_found:manage", "desk:manage", "procurement:indent_create", "procurement:grn_record", "staff:read", "console:pulse.view", "console:attendance.view", "console:transport.manage"] },
  { key: "school_it_admin", label: "School IT admin", tier: "school", base: "admin_staff", scope: "school", assignable: true,
    keep: [...DAY, "staff:read", "invites:manage", "bulk_import:run", "biometric:manage", "credentials:manage", "credentials:scan", "console:integrations.view", "console:website.manage"] },

  // Departments
  { key: "academic_coordinator", label: "Academic coordinator", tier: "department", base: "admin_staff", scope: "school", keep: [...DAY, ...ACADEMIC], assignable: true },
  { key: "hod", label: "Head of department", tier: "department", base: "admin_staff", scope: "department", keep: [...DAY, ...ACADEMIC, "exams:marks_enter"], assignable: true },
  { key: "subject_coordinator", label: "Subject coordinator", tier: "department", base: "teacher", scope: "department", keep: "all", assignable: true },
  { key: "accountant", label: "Accountant", tier: "department", base: "accountant", scope: "school", keep: "all", assignable: true },
  { key: "fee_manager", label: "Fee manager", tier: "department", base: "accountant", scope: "school", keep: [...DAY, ...MONEY, "sis:read", "console:attendance.view"], assignable: true },
  { key: "hr_manager", label: "HR manager", tier: "department", base: "admin_staff", scope: "school", keep: [...DAY, "staff:read", "staff:manage", "invites:manage", "hr:office", "staff_attendance:manage", "biometric:manage", "console:people.view", "substitutes:assign", "approvals:read"], assignable: true },
  { key: "exam_controller", label: "Exam controller", tier: "department", base: "admin_staff", scope: "school",
    keep: [...DAY, "academics:read", "sis:read", "timetable:read", "exams:read", "exams:manage", "exams:marks_read", "exams:marks_enter", "exams:marks_verify", "report_cards:read", "promotion:read", "promotion:request", "attendance:read", "certificates:manage", "console:pulse.view", "approvals:read"], assignable: true, note: "Publishing results stays with the principal. Verifies marks entered by others; never their own." },
  { key: "admissions_officer", label: "Admissions officer", tier: "department", base: "admin_staff", scope: "school", keep: [...DAY, ...FRONT, "admissions:enroll", "sis:write", "calendar:manage", "transfers:request", "guardians:verify"], assignable: true },
  { key: "librarian", label: "Librarian", tier: "department", base: "admin_staff", scope: "school", keep: [...DAY, "sis:read", "staff:read", "classroom:read", "campus_life:read", "campus_life:record"], assignable: true },
  { key: "transport_manager", label: "Transport manager", tier: "department", base: "admin_staff", scope: "school", keep: [...DAY, "transport:read", "transport:manage", "sis:read", "campus_ops:read", "ops:read", "console:transport.manage"], assignable: true },
  { key: "counsellor", label: "Counsellor", tier: "department", base: "teacher", scope: "assigned_students", keep: [...DAY, "sis:read", "academic_intel:read", "academic_intel:evidence_write", "academic_intel:interventions_manage", "campus_life:read", "campus_life:record", "messaging:participate"], assignable: true },
  { key: "it_staff", label: "IT staff", tier: "department", base: "admin_staff", scope: "school", keep: [...DAY, "biometric:manage", "credentials:scan", "console:integrations.view"], assignable: true },

  // Teaching (all on the teacher base: they see only the sections they teach, as RLS already enforces)
  { key: "teacher", label: "Teacher", tier: "teaching", base: "teacher", scope: "class", keep: "all", assignable: true },
  { key: "senior_teacher", label: "Senior teacher", tier: "teaching", base: "teacher", scope: "class", keep: "all", assignable: true },
  { key: "class_teacher", label: "Class teacher", tier: "teaching", base: "teacher", scope: "class", keep: "all", assignable: true },
  { key: "subject_teacher", label: "Subject teacher", tier: "teaching", base: "teacher", scope: "class", keep: "all", assignable: true },
  { key: "co_teacher", label: "Co-teacher", tier: "teaching", base: "teacher", scope: "class", keep: "all", drop: ["academic_intel:grading_approve"], assignable: true },
  { key: "substitute_teacher", label: "Substitute teacher", tier: "teaching", base: "teacher", scope: "class", keep: "all", drop: ["academic_intel:grading_approve", "exams:marks_enter"], assignable: true, note: "Teaches and marks attendance; cannot enter marks or approve grades" },
  { key: "teaching_assistant", label: "Teaching assistant", tier: "teaching", base: "teacher", scope: "class", keep: "all", drop: ["academic_intel:grading_approve", "exams:marks_enter", "credentials:scan"], assignable: true },
  { key: "special_educator", label: "Special educator", tier: "teaching", base: "teacher", scope: "assigned_students", keep: "all", assignable: true },
  { key: "instructor", label: "Instructor (sport, arts, labs)", tier: "teaching", base: "teacher", scope: "class", keep: "all", drop: ["academic_intel:grading_approve"], assignable: true },

  // Non-teaching staff (narrow: they see their own work, not student records unless the job needs it)
  { key: "receptionist", label: "Receptionist", tier: "non_teaching", base: "admin_staff", scope: "school", keep: [...DAY, ...FRONT], assignable: true },
  { key: "clerk", label: "Office clerk", tier: "non_teaching", base: "admin_staff", scope: "school", keep: [...DAY, "sis:read", "certificates:manage", "desk:manage"], assignable: true },
  { key: "cashier", label: "Cashier", tier: "non_teaching", base: "accountant", scope: "school", keep: [...DAY, "payments:gateway_manage", "console:fees.view", "console:fees.write"], assignable: true },
  { key: "lab_technician", label: "Lab technician", tier: "non_teaching", base: "admin_staff", scope: "school", keep: [...DAY, "campus_ops:read", "campus_ops:write"], assignable: true },
  { key: "nurse", label: "School nurse", tier: "non_teaching", base: "admin_staff", scope: "school", keep: [...DAY, "sis:read", "campus_life:read", "campus_life:record"], assignable: true },
  { key: "driver", label: "Driver", tier: "non_teaching", base: "admin_staff", scope: "own", keep: [...DAY, "transport:read", "transport:manage"], assignable: true, note: "Opens the driver screen for the running trip" },
  { key: "conductor", label: "Bus conductor", tier: "non_teaching", base: "admin_staff", scope: "own", keep: [...DAY, "transport:read", "transport:manage"], assignable: true },
  { key: "security_guard", label: "Security", tier: "non_teaching", base: "admin_staff", scope: "campus", keep: [...DAY, "campus_ops:gate", "lost_found:manage"], assignable: true },
  { key: "housekeeping", label: "Housekeeping", tier: "non_teaching", base: "admin_staff", scope: "own", keep: DAY, assignable: true },
  { key: "maintenance", label: "Maintenance", tier: "non_teaching", base: "admin_staff", scope: "own", keep: [...DAY, "campus_ops:read", "campus_ops:write"], assignable: true },

  // Community
  { key: "student", label: "Student", tier: "community", base: "student", scope: "own", keep: "all", assignable: true },
  { key: "class_representative", label: "Class representative", tier: "community", base: "student", scope: "own", keep: "all", assignable: true },
  { key: "parent", label: "Parent", tier: "community", base: "parent", scope: "assigned_students", keep: "all", assignable: true },
  { key: "mother", label: "Mother", tier: "community", base: "parent", scope: "assigned_students", keep: "all", assignable: true },
  { key: "father", label: "Father", tier: "community", base: "parent", scope: "assigned_students", keep: "all", assignable: true },
  { key: "legal_guardian", label: "Legal guardian", tier: "community", base: "parent", scope: "assigned_students", keep: "all", assignable: true },
  { key: "authorized_caregiver", label: "Authorised caregiver", tier: "community", base: "parent", scope: "assigned_students", keep: "all", drop: ["payments:pay_own_children", "messaging:participate", "academic_intel:read_own_children"], assignable: true, note: "Pick-up and notices; no fees, marks or messages" },
  { key: "alumni", label: "Alumni", tier: "community", base: "student", scope: "own", keep: ["calendar:read", "announcements:read", "notifications:read", "push:subscribe", "portal:read"], assignable: true },
];

const BY_KEY = new Map(ROLE_CATALOG.map((r) => [r.key, r]));
export const roleDef = (key: string | null | undefined): RoleDef | undefined => (key ? BY_KEY.get(key) : undefined);
export const isDesignation = (key: string) => BY_KEY.get(key)?.base != null;

/** The designations a school may hand out on a given base role (what the "Roles and access" screen will offer). */
export const designationsFor = (base: Role) => ROLE_CATALOG.filter((r) => r.base === base && r.assignable);

/**
 * The permissions a membership really has. Unknown, missing or mismatched designations fall back to the base role, so
 * a membership can never lose access by a typo, and never gain more than its base role.
 */
export function effectivePermissions(base: Role, designation?: string | null): ReadonlySet<Permission> {
  const all = RBAC_MATRIX[base];
  const d = roleDef(designation);
  if (!d || d.base !== base) return new Set(all);
  const kept = d.keep === "all" ? all : all.filter((p) => (d.keep as readonly Permission[]).includes(p));
  const drop = new Set(d.drop ?? []);
  return new Set(kept.filter((p) => !drop.has(p)));
}

designationHook.allows = (base, designation, p) => effectivePermissions(base, designation).has(p);
