import type { Permission } from "@/lib/auth/rbac";
import { SCHOOL_REACH, type Source } from "./engine";

/**
 * Roles above a school, independent of school roles (docs/architecture/authz-v2.md §2.1).
 *
 * DronaIQ HQ roles act on the platform (`hq:*` permissions) and never hold a school permission by themselves: reaching
 * into a school takes a time-boxed support session. Group (trust) roles see their group's schools READ-ONLY; writing
 * inside a school always needs a membership of that school.
 */

export const HQ_ROLES = ["owner", "super_admin", "platform_admin", "technical", "security", "support", "billing", "auditor"] as const;
export type HqRole = (typeof HQ_ROLES)[number];
export const HQ_ROLE_LABEL: Record<HqRole, string> = {
  owner: "Owner", super_admin: "Super admin", platform_admin: "Platform admin", technical: "Technical", security: "Security", support: "Support", billing: "Billing", auditor: "Auditor",
};

export const HQ_PERMISSIONS = [
  "hq:schools.read", "hq:schools.manage", "hq:schools.suspend", "hq:groups.manage", "hq:site.edit", "hq:aira.manage",
  "hq:billing.read", "hq:billing.manage", "hq:support.read", "hq:support.reply", "hq:support.session_read", "hq:support.session_write_approve",
  "hq:security.manage", "hq:audit.read", "hq:platform.configure", "hq:admins.manage",
] as const;
export type HqPermission = (typeof HQ_PERMISSIONS)[number];

const ALL_HQ = HQ_PERMISSIONS;
export const HQ_MATRIX: Readonly<Record<HqRole, readonly HqPermission[]>> = {
  owner: ALL_HQ,
  super_admin: ALL_HQ.filter((p) => p !== "hq:admins.manage"),
  platform_admin: ["hq:schools.read", "hq:schools.manage", "hq:groups.manage", "hq:site.edit", "hq:aira.manage", "hq:billing.read", "hq:support.read", "hq:support.reply", "hq:support.session_read"],
  technical: ["hq:schools.read", "hq:platform.configure", "hq:support.read", "hq:support.session_read", "hq:audit.read"],
  security: ["hq:schools.read", "hq:schools.suspend", "hq:security.manage", "hq:audit.read", "hq:support.session_write_approve"],
  support: ["hq:schools.read", "hq:support.read", "hq:support.reply", "hq:support.session_read"],
  billing: ["hq:schools.read", "hq:billing.read", "hq:billing.manage"],
  auditor: ["hq:schools.read", "hq:billing.read", "hq:support.read", "hq:audit.read"],
};

export const isHqRole = (v: unknown): v is HqRole => typeof v === "string" && (HQ_ROLES as readonly string[]).includes(v);
/**
 * A role that is absent (null or undefined: a row from before migration 061) gets the platform-admin set, which is what
 * it had. A role that is present but not one of ours (a typo, a role from a later version) gets nothing: fail closed.
 */
export const hqCan = (role: string | null | undefined, p: HqPermission) => {
  if (role === null || role === undefined) return HQ_MATRIX.platform_admin.includes(p);
  return isHqRole(role) && HQ_MATRIX[role].includes(p);
};

/** Only the owner manages HQ staff, and nobody changes their own HQ role. */
export function mayChangeHqRole(actor: { userId: string; role: string }, target: { userId: string }, next: string): { ok: true } | { ok: false; message: string } {
  if (!hqCan(actor.role, "hq:admins.manage")) return { ok: false, message: "Only the owner manages DronaIQ staff." };
  if (actor.userId === target.userId) return { ok: false, message: "You cannot change your own role." };
  if (!isHqRole(next)) return { ok: false, message: "Unknown role." };
  return { ok: true };
}

// ─────────────────────────────── Group (trust) roles ───────────────────────────────

export const GROUP_ROLES = ["group_owner", "chairman", "group_ceo", "group_admin", "academic_director", "finance_controller", "hr_director", "group_it_admin", "regional_director", "cluster_admin"] as const;
export type GroupRole = (typeof GROUP_ROLES)[number];

const OVERSIGHT: Permission[] = ["mis:read", "approvals:read", "academics:read", "attendance:read", "exams:read", "promotion:read", "staff:read", "calendar:read", "announcements:read",
  "finance:statements_read", "finance:revenue_read", "finance:forecast_read", "console:pulse.view", "console:attendance.view", "console:people.view", "console:fees.view", "console:crm.view", "console:cbse.view"];
const ACADEMIC_READ: Permission[] = ["mis:read", "academics:read", "attendance:read", "exams:read", "exams:marks_read", "report_cards:read", "promotion:read", "academic_intel:read", "timetable:read", "console:pulse.view", "console:attendance.view"];
const FINANCE_READ: Permission[] = ["mis:read", "finance:statements_read", "finance:revenue_read", "finance:forecast_read", "console:fees.view", "console:pulse.view"];
const HR_READ: Permission[] = ["mis:read", "staff:read", "console:people.view", "approvals:read"];

/** Read-only permissions a group role holds in each school of its group. No write permission appears here (tested). */
export const GROUP_MATRIX: Readonly<Record<GroupRole, readonly Permission[]>> = {
  group_owner: OVERSIGHT, chairman: OVERSIGHT, group_ceo: OVERSIGHT, group_admin: OVERSIGHT, regional_director: OVERSIGHT, cluster_admin: OVERSIGHT,
  academic_director: ACADEMIC_READ, finance_controller: FINANCE_READ, hr_director: HR_READ, group_it_admin: ["mis:read", "console:integrations.view", "console:pulse.view"],
};
export const isGroupRole = (v: unknown): v is GroupRole => typeof v === "string" && (GROUP_ROLES as readonly string[]).includes(v);

export function groupSource(role: GroupRole, groupName: string): Source {
  return { kind: "group", label: `${groupName}: ${role.replace(/_/g, " ")}`, permissions: new Set(GROUP_MATRIX[role]), reach: SCHOOL_REACH };
}

/** A support session gives an HQ person read access (or, approved by a second HQ person, write) for a few hours. */
export function supportSource(mode: "read" | "write", expiresAt: string, readPermissions: readonly Permission[], writePermissions: readonly Permission[]): Source {
  return { kind: "support", label: `DronaIQ support (${mode}) until ${expiresAt.slice(11, 16)} UTC`, permissions: new Set(mode === "write" ? [...readPermissions, ...writePermissions] : readPermissions), reach: SCHOOL_REACH, endsAt: expiresAt };
}
