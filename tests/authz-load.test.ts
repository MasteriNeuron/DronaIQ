import { describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AuthzLoadError, loadPrincipal, loadPrincipalFacts } from "@/lib/authz/load";
import { allows, grantSource, isDelegable, mayGrant, NON_DELEGABLE_PERMISSIONS } from "@/lib/authz/engine";
import { buildPrincipal } from "@/lib/authz/principal";

/**
 * Audit findings M2 and H2 at the loader: a failed read of what narrows access must never widen it, and what the
 * school's pages cannot enforce yet (scoped grants, pinned extra roles) must give nothing.
 */
type Result = { data: unknown[] | null; error: unknown } | "throw";
const fake = (tables: Record<string, Result>): SupabaseClient => ({
  from(table: string) {
    const r = tables[table] ?? { data: [], error: null };
    const b: Record<string, unknown> = {};
    for (const m of ["select", "eq", "in", "is", "gt", "lt", "order", "limit"]) b[m] = () => b;
    b.then = (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => (r === "throw" ? Promise.reject(new Error("db down")) : Promise.resolve(r)).then(ok, bad);
    return b;
  },
} as unknown as SupabaseClient);

const failure = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return e; } };

const T = "11111111-1111-4111-8111-111111111111", U = "22222222-2222-4222-8222-222222222222", M = "33333333-3333-4333-8333-333333333333";
const ROLE = "44444444-4444-4444-8444-444444444444";
const member = { id: M, tenantId: T, role: "teacher", status: "active", designation: null };
const NOW = new Date("2026-12-17T12:00:00Z");
const grantRow = (over: Record<string, unknown> = {}) => ({ permission: "exams:marks_read", scope_kind: "school", scope_ref: null, starts_at: "2026-12-16T00:00:00Z", expires_at: "2026-12-30T00:00:00Z", revoked_at: null, ...over });

describe("fail closed on what narrows access", () => {
  it("an error reading membership_scopes throws instead of becoming 'no pins'", async () => {
    const db = fake({ membership_scopes: { data: null, error: { code: "XX000", message: "boom" } } });
    expect((await failure(loadPrincipal(db, U, member, true, NOW))) instanceof AuthzLoadError).toBe(true);
  });
  it("an exception reading membership_scopes throws too", async () => {
    expect((await failure(loadPrincipalFacts(fake({ membership_scopes: "throw" }), U, member, true, NOW))) instanceof AuthzLoadError).toBe(true);
  });
  it("an empty but successful read is fine", async () => {
    const f = await loadPrincipalFacts(fake({}), U, member, true, NOW);
    expect(f.scopes).toEqual([]);
  });
  it("errors on what only GIVES rights (before migration 061 the tables are missing) count as empty: fewer rights, never more", async () => {
    const missing = { data: null, error: { code: "42P01", message: "relation does not exist" } };
    const f = await loadPrincipalFacts(fake({ membership_roles: missing, access_grants: missing }), U, member, true, NOW);
    expect(f.extraRoles).toEqual([]);
    expect(f.grants).toEqual([]);
  });
});

describe("what cannot be enforced yet gives nothing", () => {
  it("a temporary grant limited to a class is ignored; a school-wide one is kept", async () => {
    const f = await loadPrincipalFacts(fake({ access_grants: { data: [grantRow({ scope_kind: "class", scope_ref: ROLE }), grantRow()], error: null } }), U, member, true, NOW);
    expect(f.grants.map((g) => g.scopeKind)).toEqual(["school"]);
  });
  it("an extra role that carries a pin is ignored", async () => {
    const roles = { data: [{ id: ROLE, base_role: "accountant", designation: null, starts_at: "2026-12-01T00:00:00Z", ends_at: null }], error: null };
    const pinned = await loadPrincipalFacts(fake({ membership_roles: roles, membership_scopes: { data: [{ membership_role_id: ROLE, kind: "campus", ref_id: T, ref_label: "North" }], error: null } }), U, member, true, NOW);
    expect(pinned.extraRoles).toEqual([]);
    const unpinned = await loadPrincipalFacts(fake({ membership_roles: roles }), U, member, true, NOW);
    expect(unpinned.extraRoles).toHaveLength(1);
  });
});

describe("non-delegable permissions", () => {
  it("are never carried by a temporary grant, however it got into the table", () => {
    for (const perm of NON_DELEGABLE_PERMISSIONS) {
      expect(isDelegable(perm)).toBe(false);
      expect(grantSource({ permission: perm, scopeKind: "school", scopeRef: null, startsAt: "2026-12-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", revokedAt: null }), perm).toBeNull();
    }
    const principal = buildPrincipal({ userId: U, tenantId: T, tenantActive: true, membershipActive: true, membership: { base: "accountant", designation: null }, extraRoles: [], scopes: [], grants: [{ permission: "access:grant", scopeKind: "school", scopeRef: null, startsAt: "2026-12-01T00:00:00Z", expiresAt: "2027-01-01T00:00:00Z", revokedAt: null }], teacherSections: [], children: [] });
    expect(allows(principal, "access:grant", undefined, NOW)).toBe(false);
  });
  it("a principal cannot hand one out", () => {
    const principal = buildPrincipal({ userId: U, tenantId: T, tenantActive: true, membershipActive: true, membership: { base: "principal", designation: null }, extraRoles: [], scopes: [], grants: [], teacherSections: [], children: [] });
    expect(mayGrant(principal, "exams:marks_read", NOW)).toBe(true);
    for (const perm of NON_DELEGABLE_PERMISSIONS) expect(mayGrant(principal, perm, NOW), perm).toBe(false);
  });
});

describe("the database and the server agree on what is never lent out", () => {
  it("migration 062's non_delegable list equals NON_DELEGABLE_PERMISSIONS", async () => {
    const { readFileSync } = await import("node:fs");
    const sql = readFileSync("supabase/pending/20261217000062_authz_hardening.sql", "utf8");
    const m = /non_delegable\(p_permission text\)[\s\S]*?array\[([^\]]+)\]/.exec(sql);
    const inSql = (m?.[1] ?? "").split(",").map((s) => s.trim().replace(/'/g, "")).sort();
    expect(inSql).toEqual([...NON_DELEGABLE_PERMISSIONS].sort());
  });
});
