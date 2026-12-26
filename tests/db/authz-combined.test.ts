import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb } from "./harness";

/**
 * Pending 061/062 meet the modules that are already in supabase/migrations: one campus table, and both kinds of extra
 * role keep working. Without those modules 061 must behave as it did on its own. Synthetic data only.
 */
const T = "c0b1ed00-0000-4000-8000-000000000001";
const U = (n: number) => `c0b1ed00-0000-4000-8000-0000000001${String(n).padStart(2, "0")}`;

const columns = async (db: PGlite) =>
  (await db.query<{ c: string }>("select column_name c from information_schema.columns where table_schema='public' and table_name='campuses'")).rows.map((r) => r.c);

describe("061 without the multi-campus and identity modules", () => {
  it("creates its own locked campus table", async () => {
    const db = await createDb({ before: "20261217000061", pending: true });
    expect(await columns(db)).toEqual(expect.arrayContaining(["is_main", "created_by"]));
    const [r] = (await db.query<{ a: boolean; f: boolean }>("select has_table_privilege('authenticated','public.campuses','select') a, relforcerowsecurity f from pg_class where oid='public.campuses'::regclass")).rows;
    expect(r).toEqual({ a: false, f: true });
  }, 200_000);
});

describe("061 on top of every migration", () => {
  it("keeps the multi-campus table and both extra-role tables give access", async () => {
    const db = await createDb({ pending: true });
    const cols = await columns(db);
    expect(cols).toContain("is_primary");
    expect(cols).not.toContain("is_main");

    const q = (sql: string, p: unknown[] = []) => db.query(sql, p);
    await q("insert into public.tenants (id, slug, board, name, status) values ($1,'combined','CBSE','Combined','active')", [T]);
    for (const n of [1, 2, 3]) await q("insert into auth.users (id) values ($1)", [U(n)]);
    const member = async (n: number) =>
      (await db.query<{ id: string }>("insert into public.tenant_memberships (tenant_id, user_id, role, status) values ($1,$2,'teacher','active') returning id", [T, U(n)])).rows[0]!.id;
    const [viaIam, viaAuthz] = [await member(1), await member(2)];
    await member(3);
    await q("insert into public.iam_extra_roles (tenant_id, membership_id, role, reason, granted_by) values ($1,$2,'parent','Also a parent here',$3)", [T, viaIam, U(3)]);
    await q("insert into public.membership_roles (tenant_id, membership_id, user_id, base_role, reason, granted_by) values ($1,$2,$3,'accountant','Covering accounts',$4)", [T, viaAuthz, U(2), U(3)]);

    const holds = (user: string, role: string) => as(db, { role: "authenticated", userId: user }, async () =>
      (await db.query<{ a: boolean; b: boolean }>("select private.is_tenant_member($1, array[$2]::public.membership_role[]) a, private.member_role_in($1, array[$3::text]) b", [T, role, role])).rows[0]);
    expect(await holds(U(1), "parent")).toEqual({ a: true, b: true });      // identity and access extra role
    expect(await holds(U(2), "accountant")).toEqual({ a: true, b: true });  // authorization v2 extra role
    expect(await holds(U(1), "accountant")).toEqual({ a: false, b: false });
    expect(await holds(U(3), "accountant")).toEqual({ a: false, b: false });
    expect(await holds(U(3), "teacher")).toEqual({ a: true, b: true });
  }, 200_000);

  it("is refused, not half-applied, in the other order", async () => {
    // 061 first and the multi-campus migration afterwards is NOT supported: it must fail loudly (see HANDOFF.md)
    const db = await createDb({ before: "20261217000061", pending: true });
    await expect(db.exec(readFileSync(join(process.cwd(), "supabase", "migrations", "20261219028001_multicampus_foundation.sql"), "utf8"))).rejects.toThrow(/campuses|does not exist/);
  }, 200_000);
});

describe("offboarding follows the HQ role once 061 is applied", () => {
  it("allows owner, super admin and security only", async () => {
    const db = await createDb({ pending: true });
    const roles = { owner: true, super_admin: true, security: true, platform_admin: false, technical: false, support: false, billing: false, auditor: false };
    let n = 10;
    for (const [role, allowed] of Object.entries(roles)) {
      await db.query("insert into auth.users (id) values ($1)", [U(n)]);
      await db.query("insert into public.platform_admins (user_id, email, role) values ($1,$2,$3)", [U(n), `${role}@example.test`, role]);
      const r = await db.query<{ ok: boolean }>("select private.may_offboard_schools($1) ok", [U(n++)]);
      expect(r.rows[0]!.ok, role).toBe(allowed);
    }
  }, 200_000);
});
