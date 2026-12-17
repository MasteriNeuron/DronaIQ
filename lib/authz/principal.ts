import type { Role } from "@/lib/auth/rbac";
import { grantSource, reachFor, roleSource, type Principal, type ScopeRow, type Source } from "./engine";

/** Plain facts about a person in a school, as the loader read them. Pure so the assembly is tested without a database. */
export interface PrincipalFacts {
  userId: string;
  tenantId: string;
  tenantActive: boolean;
  membershipActive: boolean;
  membership: { base: Role | null; designation: string | null };
  extraRoles: readonly { id: string; base: Role; designation: string | null; startsAt: string | null; endsAt: string | null }[];
  /** roleId null = the main membership's scope; otherwise the extra role's. */
  scopes: readonly (ScopeRow & { roleId: string | null })[];
  grants: readonly { permission: string; scopeKind: string; scopeRef: string | null; startsAt: string; expiresAt: string; revokedAt: string | null }[];
  teacherSections: readonly string[];
  children: readonly string[];
}

const implied = (base: Role, f: PrincipalFacts) => base === "teacher" ? { sections: f.teacherSections } : base === "parent" ? { students: f.children } : {};

export function buildPrincipal(f: PrincipalFacts): Principal {
  const sources: Source[] = [];
  if (f.membership.base) {
    const rows = f.scopes.filter((s) => s.roleId === null);
    sources.push(roleSource("membership", f.membership.base, f.membership.designation, reachFor(f.membership.base, f.membership.designation, rows, implied(f.membership.base, f))));
  }
  for (const r of f.extraRoles) {
    const rows = f.scopes.filter((s) => s.roleId === r.id);
    sources.push(roleSource("extra_role", r.base, r.designation, reachFor(r.base, r.designation, rows, implied(r.base, f)), { startsAt: r.startsAt, endsAt: r.endsAt }));
  }
  for (const g of f.grants) { const s = grantSource(g); if (s) sources.push(s); }
  const designations = [f.membership.designation, ...f.extraRoles.map((r) => r.designation)].filter((d): d is string => !!d);
  const bases = [...new Set([f.membership.base, ...f.extraRoles.map((r) => r.base)].filter((b): b is Role => !!b))];
  return { userId: f.userId, tenantId: f.tenantId, tenantActive: f.tenantActive, membershipActive: f.membershipActive, sources, designations, bases };
}
