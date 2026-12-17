import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isRole, type Role } from "@/lib/auth/rbac";
import { buildPrincipal, type PrincipalFacts } from "./principal";
import type { Principal } from "./engine";

/**
 * Loads everything a decision needs about one person in one school, on the server, with the server key. Reads run in
 * parallel. Until migration 061 is applied the new tables do not exist: those reads fail and count as empty, so the
 * principal has exactly its membership's rights (the secure default: an error can only take rights away).
 */
export interface MembershipFacts { id?: string; tenantId: string; role: string; status: string; designation: string | null }

const rowsOrEmpty = async <T>(q: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> => {
  try { const { data, error } = await q; return error ? [] : data ?? []; } catch { return []; }
};

export async function loadPrincipalFacts(db: SupabaseClient, userId: string, m: MembershipFacts, tenantActive: boolean, now = new Date()): Promise<PrincipalFacts> {
  const nowIso = now.toISOString();
  const [extra, grants] = await Promise.all([
    rowsOrEmpty<Record<string, unknown>>(db.from("membership_roles").select("id, base_role, designation, starts_at, ends_at").eq("tenant_id", m.tenantId).eq("user_id", userId).eq("status", "active")),
    rowsOrEmpty<Record<string, unknown>>(db.from("access_grants").select("permission, scope_kind, scope_ref, starts_at, expires_at, revoked_at").eq("tenant_id", m.tenantId).eq("user_id", userId).is("revoked_at", null).gt("expires_at", nowIso)),
  ]);
  const extraRoles = extra.filter((r) => isRole(String(r.base_role))).map((r) => ({ id: String(r.id), base: String(r.base_role) as Role, designation: (r.designation as string | null) ?? null, startsAt: (r.starts_at as string) ?? null, endsAt: (r.ends_at as string | null) ?? null }));
  const bases = new Set<string>([m.role, ...extraRoles.map((r) => r.base)]);

  const membershipIds = m.id ? [m.id] : [];
  const [scopes, sections, children] = await Promise.all([
    membershipIds.length ? rowsOrEmpty<Record<string, unknown>>(db.from("membership_scopes").select("membership_role_id, kind, ref_id, ref_label").eq("tenant_id", m.tenantId).in("membership_id", membershipIds)) : Promise.resolve([]),
    bases.has("teacher") ? teacherSections(db, m.tenantId, userId) : Promise.resolve([] as string[]),
    bases.has("parent") ? guardianChildren(db, m.tenantId, userId) : Promise.resolve([] as string[]),
  ]);

  return {
    userId, tenantId: m.tenantId, tenantActive, membershipActive: m.status === "active",
    membership: { base: isRole(m.role) ? m.role : null, designation: m.designation },
    extraRoles,
    scopes: scopes.map((s) => ({ roleId: (s.membership_role_id as string | null) ?? null, kind: s.kind as never, refId: (s.ref_id as string | null) ?? null, refLabel: (s.ref_label as string | null) ?? null })),
    grants: grants.map((g) => ({ permission: String(g.permission), scopeKind: String(g.scope_kind), scopeRef: (g.scope_ref as string | null) ?? null, startsAt: String(g.starts_at), expiresAt: String(g.expires_at), revokedAt: (g.revoked_at as string | null) ?? null })),
    teacherSections: sections, children,
  };
}

async function teacherSections(db: SupabaseClient, tenantId: string, userId: string): Promise<string[]> {
  const staff = await rowsOrEmpty<{ id: string }>(db.from("staff_profiles").select("id").eq("tenant_id", tenantId).eq("user_id", userId));
  if (!staff.length) return [];
  const rows = await rowsOrEmpty<{ section_id: string }>(db.from("teacher_assignments").select("section_id").eq("tenant_id", tenantId).in("staff_id", staff.map((s) => s.id)));
  return [...new Set(rows.map((r) => r.section_id))];
}

async function guardianChildren(db: SupabaseClient, tenantId: string, userId: string): Promise<string[]> {
  const g = await rowsOrEmpty<{ id: string }>(db.from("guardians").select("id").eq("tenant_id", tenantId).eq("user_id", userId));
  if (!g.length) return [];
  const rows = await rowsOrEmpty<{ student_id: string }>(db.from("student_guardians").select("student_id").eq("tenant_id", tenantId).in("guardian_id", g.map((x) => x.id)));
  return [...new Set(rows.map((r) => r.student_id))];
}

export async function loadPrincipal(db: SupabaseClient, userId: string, m: MembershipFacts, tenantActive: boolean, now = new Date()): Promise<Principal> {
  return buildPrincipal(await loadPrincipalFacts(db, userId, m, tenantActive, now));
}
