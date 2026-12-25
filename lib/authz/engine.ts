import { RBAC_MATRIX, isPermission, isRole, type Permission, type Role } from "@/lib/auth/rbac";
import { effectivePermissions, roleDef, type Scope } from "@/lib/auth/roleCatalog";

/**
 * THE authorization decision (docs/architecture/authz-v2.md §2.2). Pure: the server loads a Principal
 * (lib/authz/load.ts) and every API route, console page, portal and workflow asks this file.
 *
 * Order: tenant isolation → status → role sources (RBAC) + temporary grants → reach (scopes, ABAC) → decision.
 * Separation of duties for approvals is `decideApproval`. A denial always carries a reason.
 */

export interface Reach {
  school: boolean;
  own: boolean;
  campuses: readonly string[];
  departments: readonly string[]; // department ids or kinds ("examinations")
  classes: readonly string[];
  sections: readonly string[];
  subjects: readonly string[];
  students: readonly string[];
}
export const NO_REACH: Reach = { school: false, own: false, campuses: [], departments: [], classes: [], sections: [], subjects: [], students: [] };
export const SCHOOL_REACH: Reach = { ...NO_REACH, school: true };

export type SourceKind = "membership" | "extra_role" | "grant" | "group" | "support";
export interface Source {
  kind: SourceKind;
  label: string;
  permissions: ReadonlySet<Permission>;
  reach: Reach;
  /** ISO times; a source outside its window is ignored at decision time (expiry never waits for a sweep). */
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface Principal {
  userId: string;
  tenantId: string;
  tenantActive: boolean;
  membershipActive: boolean;
  sources: readonly Source[];
  /** Catalogue roles held (main and active extra), e.g. "librarian": opens that department's portal. */
  designations?: readonly string[];
  /** Base roles held (main and extra): the role portals (teacher, parent, student) follow these, not permissions. */
  bases?: readonly Role[];
}

/** What is being acted on. Only `tenantId` is required; the rest narrows the check (ABAC). */
export interface Resource {
  tenantId: string;
  campusId?: string | null;
  departmentId?: string | null;
  departmentKind?: string | null;
  classId?: string | null;
  sectionId?: string | null;
  subjectId?: string | null;
  studentId?: string | null;
  ownerUserId?: string | null;
}

export type DenyReason = "unauthenticated" | "other_school" | "school_suspended" | "membership_inactive" | "missing_permission" | "out_of_scope" | "self_decision" | "subject_decision";
export type Decision = { allow: true; via: string } | { allow: false; reason: DenyReason };

const active = (s: Source, now: Date) => (!s.startsAt || new Date(s.startsAt) <= now) && (!s.endsAt || new Date(s.endsAt) > now);

/** Does a reach cover a resource? With no narrowing attribute on the resource, only school-wide reach covers it. */
export function covers(reach: Reach, r: Resource, userId: string): boolean {
  if (reach.school) return true;
  if (reach.own && r.ownerUserId && r.ownerUserId === userId) return true;
  const hit = (list: readonly string[], v?: string | null) => !!v && list.includes(v);
  return hit(reach.campuses, r.campusId) || hit(reach.departments, r.departmentId) || hit(reach.departments, r.departmentKind)
    || hit(reach.classes, r.classId) || hit(reach.sections, r.sectionId) || hit(reach.subjects, r.subjectId) || hit(reach.students, r.studentId);
}

export function decide(p: Principal | null, permission: Permission, resource?: Resource, now = new Date()): Decision {
  if (!p) return { allow: false, reason: "unauthenticated" };
  if (resource && resource.tenantId !== p.tenantId) return { allow: false, reason: "other_school" };
  if (!p.tenantActive) return { allow: false, reason: "school_suspended" };
  if (!p.membershipActive) return { allow: false, reason: "membership_inactive" };
  let held = false;
  for (const s of p.sources) {
    if (!active(s, now) || !s.permissions.has(permission)) continue;
    held = true;
    if (!resource || covers(s.reach, resource, p.userId)) return { allow: true, via: s.label };
  }
  return { allow: false, reason: held ? "out_of_scope" : "missing_permission" };
}

export const allows = (p: Principal | null, permission: Permission, resource?: Resource, now?: Date) => decide(p, permission, resource, now).allow;

/** Every permission the principal holds right now (any scope): drives navigation and portal families. */
export function heldPermissions(p: Principal, now = new Date()): ReadonlySet<Permission> {
  const out = new Set<Permission>();
  for (const s of p.sources) if (active(s, now)) for (const x of s.permissions) out.add(x);
  return out;
}

/**
 * Where a permission reaches, for filtering lists: `all` or the union of every source's reach. A list query must
 * apply this; a coarse `decide` without a resource only says "somewhere".
 */
export function dataScope(p: Principal, permission: Permission, now = new Date()): { all: true } | { all: false; reach: Reach } {
  const merged: { -readonly [K in keyof Reach]: Reach[K] extends boolean ? boolean : string[] } = { school: false, own: false, campuses: [], departments: [], classes: [], sections: [], subjects: [], students: [] };
  for (const s of p.sources) {
    if (!active(s, now) || !s.permissions.has(permission)) continue;
    if (s.reach.school) return { all: true };
    merged.own ||= s.reach.own;
    for (const k of ["campuses", "departments", "classes", "sections", "subjects", "students"] as const) merged[k].push(...s.reach[k].filter((v) => !merged[k].includes(v)));
  }
  return { all: false, reach: merged };
}

// ─────────────────────────────── Separation of duties ───────────────────────────────

export interface ApprovalSubject {
  tenantId: string;
  requestedBy: string;
  subjectUserId?: string | null;
  campusId?: string | null;
  departmentKind?: string | null;
}

/** May this principal decide this request? Never the requester or the person it is about; then the permission in scope. */
export function decideApproval(p: Principal | null, decidePermission: Permission, req: ApprovalSubject, now = new Date()): Decision {
  if (!p) return { allow: false, reason: "unauthenticated" };
  if (req.tenantId !== p.tenantId) return { allow: false, reason: "other_school" };
  if (req.requestedBy === p.userId) return { allow: false, reason: "self_decision" };
  if (req.subjectUserId && req.subjectUserId === p.userId) return { allow: false, reason: "subject_decision" };
  const resource: Resource = { tenantId: req.tenantId, campusId: req.campusId, departmentKind: req.departmentKind };
  // a request with no campus or department is school-wide: only a school-wide decider may take it
  return decide(p, decidePermission, resource, now);
}

// ─────────────────────────────── Building sources ───────────────────────────────

export interface ScopeRow { kind: "section" | "class" | "subject" | "department" | "campus" | "student"; refId: string | null; refLabel?: string | null }

const DEFAULT_SCOPE: Record<Role, Scope> = { super_admin: "school", trustee: "school", principal: "school", admin_staff: "school", accountant: "school", teacher: "class", parent: "assigned_students", student: "own" };

/**
 * The reach of a role: school-wide roles reach the school; narrow ones reach what their scope rows (and, for teachers
 * and parents, the data the loader found: sections taught, children) name. Unknown scope rows add nothing.
 */
export function reachFor(base: Role, designation: string | null | undefined, rows: readonly ScopeRow[], implied: Partial<Reach> = {}): Reach {
  const d = roleDef(designation);
  const scope: Scope = d && d.base === base ? d.scope : DEFAULT_SCOPE[base];
  if (scope === "school" || scope === "group" || scope === "platform") {
    // a school-wide role pinned to a campus or department by its scope rows is narrowed to them
    if (!rows.some((r) => r.kind === "campus" || r.kind === "department")) return SCHOOL_REACH;
  }
  const pick = (k: ScopeRow["kind"]) => rows.filter((r) => r.kind === k).map((r) => r.refId ?? r.refLabel ?? "").filter(Boolean);
  return {
    school: false,
    own: scope === "own" || base === "student",
    campuses: [...pick("campus"), ...(implied.campuses ?? [])],
    departments: [...pick("department"), ...(implied.departments ?? [])],
    classes: [...pick("class"), ...(implied.classes ?? [])],
    sections: [...pick("section"), ...(implied.sections ?? [])],
    subjects: [...pick("subject"), ...(implied.subjects ?? [])],
    students: [...pick("student"), ...(implied.students ?? [])],
  };
}

export const BASE_LABEL: Readonly<Record<Role, string>> = { super_admin: "School super admin", trustee: "Trustee", principal: "Principal", admin_staff: "Office staff", accountant: "Accountant", teacher: "Teacher", parent: "Parent", student: "Student" };

export function roleSource(kind: "membership" | "extra_role", base: Role, designation: string | null | undefined, reach: Reach, window: { startsAt?: string | null; endsAt?: string | null } = {}): Source {
  const label = roleDef(designation)?.base === base ? roleDef(designation)!.label : BASE_LABEL[base];
  return { kind, label: kind === "membership" ? label : `${label} (additional role)`, permissions: effectivePermissions(base, designation), reach, ...window };
}

export interface GrantRow { permission: string; scopeKind: string; scopeRef: string | null; startsAt: string; expiresAt: string; revokedAt: string | null }

/**
 * Permissions a temporary grant can never carry: they let the holder hand out or decide access themselves, so a grant of
 * one would be privilege escalation. Mirrored in the database (approval_decide, access_grants check, migration 062).
 */
export const NON_DELEGABLE_PERMISSIONS: readonly string[] = ["access:grant", "roles:assign_extra", "org:manage", "approvals:decide", "console:roles.manage"];
export const isDelegable = (permission: string) => !NON_DELEGABLE_PERMISSIONS.includes(permission);

/** A temporary grant: one permission, its scope, its window. Revoked, unknown or non-delegable permissions give nothing. */
export function grantSource(g: GrantRow): Source | null {
  if (g.revokedAt || !isPermission(g.permission) || !isDelegable(g.permission)) return null;
  const reach: Reach = g.scopeKind === "school" ? SCHOOL_REACH : {
    ...NO_REACH,
    campuses: g.scopeKind === "campus" && g.scopeRef ? [g.scopeRef] : [],
    departments: g.scopeKind === "department" && g.scopeRef ? [g.scopeRef] : [],
    classes: g.scopeKind === "class" && g.scopeRef ? [g.scopeRef] : [],
    sections: g.scopeKind === "section" && g.scopeRef ? [g.scopeRef] : [],
    subjects: g.scopeKind === "subject" && g.scopeRef ? [g.scopeRef] : [],
    students: g.scopeKind === "student" && g.scopeRef ? [g.scopeRef] : [],
  };
  return { kind: "grant", label: `Temporary access until ${g.expiresAt.slice(0, 10)}`, permissions: new Set([g.permission as Permission]), reach, startsAt: g.startsAt, endsAt: g.expiresAt };
}

/** A grant can only hand out what the granter could do themselves, school-wide (no laundering of narrow rights). */
export function mayGrant(granter: Principal, permission: string, now = new Date()): boolean {
  if (!isPermission(permission) || !isDelegable(permission)) return false;
  return allows(granter, "access:grant", undefined, now) && allows(granter, permission, { tenantId: granter.tenantId }, now);
}

/** Base roles a school may add as extra roles (DronaIQ-only roles never). */
export const EXTRA_ROLE_BASES: readonly Role[] = ["principal", "admin_staff", "accountant", "teacher", "parent", "student"];
export const isExtraRoleBase = (v: string): v is Role => isRole(v) && EXTRA_ROLE_BASES.includes(v);
/** Sanity: no base role exists without permissions (guards a typo in RBAC_MATRIX from producing an empty source). */
export const hasPermissions = (base: Role) => RBAC_MATRIX[base].length > 0;
