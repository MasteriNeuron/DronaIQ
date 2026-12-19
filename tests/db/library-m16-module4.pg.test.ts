import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import { BOOTSTRAP } from "./harness";
import { pgEnabled } from "./pgReal";
import { S, TA, U, lib, seedLib, type Exec } from "./lib-fixture";

/**
 * Cross-module check against the REAL Module 4 contract (public.authorize_guardian_access). Module 4 lives on its own branch, so this test
 * runs only when M04_MIGRATIONS_DIR points at that branch's supabase/migrations folder AND LIB_PG_URL names a local disposable server.
 * It applies this branch's migrations, then Module 4's four guardian migrations, and proves the library trusts only what Module 4 allows.
 */
const M04 = process.env.M04_MIGRATIONS_DIR;
const enabled = pgEnabled && !!M04;
const code = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as { code?: string }).code ?? String(e); } throw new Error("expected an error"); };

describe.skipIf(!enabled)("Module 16 against the real Module 4 guardian contract", () => {
  let client: InstanceType<typeof pg.Client>; let name = ""; let f: ReturnType<typeof lib>; let x: Exec;
  const url = (db: string) => { const u = new URL(process.env.LIB_PG_URL!); u.pathname = `/${db}`; return u.toString(); };
  const R = async (fn: string, args: Record<string, unknown>) => (await f.call(fn, args)) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  beforeAll(async () => {
    name = `lib_m4_${Date.now().toString(36)}`;
    const admin = new pg.Client({ connectionString: url("postgres") }); await admin.connect(); await admin.query(`create database ${name}`); await admin.end();
    client = new pg.Client({ connectionString: url(name) }); await client.connect();
    await client.query(BOOTSTRAP.replace(/create role (\w+) nologin( bypassrls)?;/g, (_m, r, b) => `do $$ begin if not exists (select 1 from pg_roles where rolname='${r}') then create role ${r} nologin${b ?? ""}; end if; end $$;`));
    const mine = join(process.cwd(), "supabase", "migrations");
    for (const n of readdirSync(mine).filter((n) => n.endsWith(".sql")).sort()) await client.query(readFileSync(join(mine, n), "utf8"));
    for (const n of readdirSync(M04!).filter((n) => /^2026122100007[0-3]_/.test(n)).sort()) await client.query(readFileSync(join(M04!, n), "utf8"));
    x = { q: async <T,>(sql: string, p: unknown[] = []) => (await client.query(sql, p)).rows as T[] };
    await seedLib(x); f = lib(x);
    await R("library_adapter_set_v1", f.A(U.principal, { p_key: "guardian_access", p_status: "available", p_contract_version: "v1", p_config: { category: "homework" }, p_note: "module 4" }));
  }, 240_000);
  afterAll(async () => {
    await client?.end().catch(() => undefined);
    const a = new pg.Client({ connectionString: url("postgres") }); await a.connect(); await a.query(`drop database if exists ${name} with (force)`); await a.end();
  }, 60_000);

  it("follows Module 4's verdict on an existing school-record link: pending and disputed links are refused, a verified link is allowed", async () => {
    const b = await f.book({ copies: 3 }); const l = await f.issue(b, { student: S.s1 });
    const setStatus = (st: string) => x.q(`update public.student_guardians set verification_status = $1 where tenant_id = $2 and student_id = $3`, [st, TA, S.s1]);
    await setStatus("pending");
    expect(await code(R("library_renew_v1", f.A(U.parent1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
    expect((await R("library_my_borrowers_v1", f.A(U.parent1))).student_ids).toEqual([]);
    await setStatus("disputed");
    expect(await code(R("library_renew_v1", f.A(U.parent1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
    await setStatus("verified");
    expect((await R("library_renew_v1", f.A(U.parent1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") }))).replayed).toBe(false);
    expect((await R("library_my_borrowers_v1", f.A(U.parent1))).student_ids).toEqual([S.s1]);
  });

  it("after Module 4 verifies the relationship the parent is allowed, and a custody restriction takes that away again", async () => {
    const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
    const g = await R("create_fam_guardian", A(U.admin, { p_full_name: "Synthetic Guardian Three", p_phone: "+919800000077", p_email: null, p_occupation: null }));
    await R("bind_guardian_user", A(U.principal, { p_guardian_id: g.guardian_id, p_user_id: U.stranger, p_proof_note: "Checked school ID card in person" }));
    const link = await R("request_guardian_link", A(U.admin, { p_student_id: S.s3, p_guardian_id: g.guardian_id, p_relationship: "mother" }));
    await R("decide_guardian_link", A(U.principal, { p_link_id: link.link_id, p_decision: "approve", p_note: "Checked the admission record" }));
    const b = await f.book({ copies: 2 }); const l = await f.issue(b, { student: S.s3 });
    expect((await R("library_renew_v1", f.A(U.stranger, { p_loan_id: l.id, p_idempotency_key: f.key("rn") }))).replayed).toBe(false);
    expect((await R("library_my_borrowers_v1", f.A(U.stranger))).student_ids).toContain(S.s3);
    // a court-ordered restriction on homework-category access (the category the adapter is configured with)
    const o = await R("create_fam_custody_order", A(U.principal, { p_student_id: S.s3, p_order_kind: "court_order", p_order_ref: "CASE-LIB-1", p_issued_by: "Synthetic Family Court",
      p_effective_from: new Date(Date.now() - 86_400_000).toISOString().slice(0, 10), p_effective_to: null, p_document_ref: null, p_summary: "Synthetic order", p_supersedes_id: null }));
    await R("add_fam_restriction", A(U.principal, { p_order_id: o.order_id, p_guardian_id: g.guardian_id, p_kind: "no_info_access", p_categories: [], p_blocks_emergency: false, p_note: null }));
    await R("activate_fam_custody_order", A(U.principal2, { p_order_id: o.order_id }));
    expect(await code(R("library_renew_v1", f.A(U.stranger, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
    expect((await R("library_my_borrowers_v1", f.A(U.stranger))).student_ids).not.toContain(S.s3);
  });
});
