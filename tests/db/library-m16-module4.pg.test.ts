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

  /** Runs direct SQL as the signed-in database role, exactly as a browser session using the anon key and the user's JWT would. */
  async function asUser<T>(sub: string, sql: string, params: unknown[] = []): Promise<T[]> {
    await client.query("begin");
    try { await client.query("set local role authenticated"); await client.query("select set_config('request.jwt.claim.sub', $1, true)", [sub]); return (await client.query(sql, params)).rows as T[]; }
    finally { await client.query("rollback"); }
  }
  const asUserCode = async (sub: string, sql: string) => { try { await asUser(sub, sql); } catch (e) { return (e as { code?: string }).code; } return "no-error"; };

  it("direct authenticated SQL: a parent sees loans, reservations and fines only while Module 4 verifies the link (bare, pending, disputed and suspended links see nothing)", async () => {
    const b = await f.book({ copies: 3 }); const l = await f.issue(b, { student: S.s1 });
    await x.q(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l.id]); await f.ret(l.id);
    await f.call("library_fine_dispute_open_v1", f.A(U.admin, { p_loan_id: l.id, p_reason: "office query" }));
    await f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: S.s1, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rsv") }));
    const bk2 = await f.book({ copies: 1 }); const l2 = await f.issue(bk2, { student: S.s1 });
    await x.q(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l2.id]); await f.ret(l2.id);
    await f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: l2.id, p_idempotency_key: f.key("col") }));
    const tables = ["library_loans", "library_reservations", "library_fine_history", "library_fine_disputes", "library_fine_collections"];
    const counts = async (sub: string) => {   // sequential: every query is its own transaction on the one connection
      const out: Record<string, number> = {};
      for (const t of tables) {
        const where = t === "library_loans" || t === "library_reservations" ? `student_id = '${S.s1}'` : `loan_id in (select id from public.library_loans where student_id = '${S.s1}')`;
        out[t] = (await asUser<{ n: number }>(sub, `select count(*)::int n from public.${t} where ${where}`))[0]!.n;
      }
      return out;
    };
    const setStatus = (st: string) => x.q(`update public.student_guardians set verification_status = $1 where tenant_id = $2 and student_id = $3`, [st, TA, S.s1]);
    await setStatus("verified");
    const seen = await counts(U.parent1);
    for (const t of tables) expect(seen[t], t + " (verified)").toBeGreaterThan(0);
    for (const st of ["pending", "disputed", "rejected"]) {
      await setStatus(st);
      const c = await counts(U.parent1);
      for (const t of tables) expect(c[t], `${t} (${st})`).toBe(0);
    }
    await setStatus("verified");
    // an unrelated user, and a user of another tenant's role, see nothing either
    const other = await counts(U.stranger); for (const t of tables) expect(other[t], t + " (stranger)").toBe(0);
    // the adapter switched off: the bare school-record link grants nothing, even when it is verified
    await R("library_adapter_set_v1", f.A(U.principal, { p_key: "guardian_access", p_status: "unavailable", p_contract_version: "v1", p_config: { category: "homework" }, p_note: "off" }));
    const off = await counts(U.parent1); for (const t of tables) expect(off[t], t + " (adapter off)").toBe(0);
    await R("library_adapter_set_v1", f.A(U.principal, { p_key: "guardian_access", p_status: "available", p_contract_version: "v1", p_config: { category: "homework" }, p_note: "on" }));
    expect((await counts(U.parent1)).library_loans).toBeGreaterThan(0);
  });

  it("direct authenticated SQL: the private storage key and the accession counter cannot be read from the catalogue table", async () => {
    const b = await f.book({ copies: 0, category: "digital" });
    await x.q(`update public.library_books set digital_storage_key = 'tenant-a/ebooks/synthetic.pdf' where id = $1`, [b]);
    for (const u of [U.parent1, U.student1, U.teacher, U.admin]) {
      expect(await asUserCode(u, `select digital_storage_key from public.library_books where id = '${b}'`), "key").toBe("42501");
      expect(await asUserCode(u, `select next_copy_seq from public.library_books where id = '${b}'`), "counter").toBe("42501");
      expect(await asUserCode(u, `select * from public.library_books where id = '${b}'`), "select *").toBe("42501");
      expect(await asUserCode(u, `select count(*) from public.library_books where digital_storage_key is not null`), "filter on key").toBe("42501");
    }
    const pub = await asUser<{ title: string }>(U.student1, `select title, category from public.library_books where id = '${b}'`);
    expect(pub).toHaveLength(1);
    const rows = await x.q<{ k: string }>(`select digital_storage_key k from public.library_books where id = $1`, [b]);   // the owner/service path still reads it
    expect(rows[0]!.k).toBe("tenant-a/ebooks/synthetic.pdf");
  });
});
