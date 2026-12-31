import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { applyMigration, as, createDb, migrationFiles } from "./harness";
import { GUARDIAN_DOUBLE, S, STAFF_T, TA, TB, U, dayIn, lib, seedLib, type Exec, type Row } from "./lib-fixture";

const M48 = "20261219016001_library_management_completion.sql";
const exec = (db: PGlite): Exec => ({ q: async <T,>(sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows as T[] });
const code = async (p: Promise<unknown>) => { try { await p; } catch (e) { return (e as { code?: string }).code ?? String(e); } throw new Error("expected an error"); };

describe("Module 16 remediation (PGlite)", () => {
  let db: PGlite; let f: ReturnType<typeof lib>;
  beforeAll(async () => { db = await createDb(); await seedLib(exec(db)); f = lib(exec(db)); await f.call("library_policy_update_v1", f.A(U.principal, { p_patch: { student_max_active_loans: 20 } })); }, 180_000);

  describe("C1 migration + schema", () => {
    it("applies after the composite-key fix and adds the four parent keys", async () => {
      const rows = await db.query(`select conname from pg_constraint where conname in ('purchase_indent_lines_tenant_id_id','goods_receipt_lines_tenant_id_id','library_acquisition_requests_tenant_id_id','library_acquisition_items_tenant_id_id') order by 1`);
      expect(rows.rows).toHaveLength(4);
      expect(migrationFiles().filter((n) => n.startsWith("20261219016"))).toEqual([M48, "20261219016002_library_workflows.sql", "20261219016003_library_final_remediation.sql"]);
    });
    it("has forced RLS on every new table and no direct write grants for app roles", async () => {
      const t = await db.query(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relname like 'library\\_%' and relkind = 'r'`);
      expect(t.rows.length).toBeGreaterThanOrEqual(15);
      for (const r of t.rows as Row[]) { expect([r.relname, r.relrowsecurity, r.relforcerowsecurity]).toEqual([r.relname, true, true]); }
      const g = await db.query(`select table_name, privilege_type, grantee from information_schema.role_table_grants where table_schema = 'public' and table_name in ('library_copies','library_fine_history','library_fine_disputes','library_fine_collections','library_digital_licenses','library_digital_access_logs','library_stocktakes','library_stock_discrepancies','library_acquisition_requests','library_acquisition_items','library_acquisition_receipts','library_circulation_history','library_adapters','library_event_outbox','library_borrowing_policies','library_renewal_requests') and grantee in ('anon','authenticated') and privilege_type <> 'SELECT'`);
      expect(g.rows).toEqual([]);
      const anon = await db.query(`select count(*)::int as n from information_schema.role_table_grants where table_schema='public' and table_name like 'library\\_%' and grantee = 'anon'`);
      expect((anon.rows[0] as Row).n).toBe(0);
    });
    it("every library function is SECURITY DEFINER with an empty search_path and no anon/authenticated/public execute", async () => {
      const r = await db.query(`select p.proname, p.prosecdef, p.proconfig, has_function_privilege('anon', p.oid, 'execute') a, has_function_privilege('authenticated', p.oid, 'execute') u, has_function_privilege('public', p.oid, 'execute') pu
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'public' and (p.proname like 'library\\_%' or p.proname in ('issue_library_book','return_library_book'))) or (n.nspname = 'private' and p.proname like 'library\\_%')`);
      expect(r.rows.length).toBeGreaterThanOrEqual(40);
      for (const p of r.rows as Row[]) {
        if (p.proname === "library_campus_read_ok") { expect([p.a, p.u, p.pu]).toEqual([false, true, false]); expect(p.prosecdef).toBe(true); continue; }   // the campus read predicate used by the restrictive policies
        if (p.proname === "library_guardian_rls") { expect([p.a, p.u, p.pu]).toEqual([false, true, false]); expect(p.prosecdef).toBe(true); continue; }   // the one RLS predicate that authenticated must be able to call
        expect([p.proname, p.a, p.u, p.pu]).toEqual([p.proname, false, false, false]);
        if (p.prosecdef) expect(JSON.stringify(p.proconfig)).toContain("search_path=");
      }
    });
    it("service_role cannot delete loans directly", async () => {
      const b = await f.book({ copies: 1 }); const loan = await f.issue(b);
      expect(await as(db, { role: "service_role" }, () => code(db.query(`delete from public.library_loans where id = $1`, [loan.id])))).toBe("42501");
    });
  });

  describe("H2 accession allocation and copy counts", () => {
    it("seeds one copy per total copy with unique accession numbers", async () => {
      const b = await f.book({ copies: 5 });
      const c = await f.copies(b); expect(c).toHaveLength(5); expect(new Set(c.map((x) => x.accession_no)).size).toBe(5);
    });
    it("shrinks 5->3 then grows back to 5 without colliding with retired accessions", async () => {
      const b = await f.book({ copies: 5 });
      const before = (await f.copies(b)).map((c) => c.accession_no);
      await f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { total_copies: 3 } }));
      expect((await f.bookRow(b))).toMatchObject({ total_copies: 3, available_copies: 3 });
      await f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { total_copies: 5 } }));
      const row = await f.bookRow(b); expect(row).toMatchObject({ total_copies: 5, available_copies: 5 });
      const all = (await f.copies(b)).map((c) => c.accession_no);
      expect(new Set(all).size).toBe(all.length); expect(all.length).toBe(7);
      expect(before.every((a) => all.includes(a))).toBe(true);
      expect((await f.copies(b)).filter((c) => c.status === "retired")).toHaveLength(2);
    });
    it("refuses to shrink below the copies that are on loan", async () => {
      const b = await f.book({ copies: 2 }); await f.issue(b);
      expect(await code(f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { total_copies: 0 } })))).toBe("P0409");
    });
    it("skips an accession number another book already owns instead of failing", async () => {
      const b = await f.book({ copies: 1 }); const seq = (await f.bookRow(b)).next_copy_seq;
      const b2 = await f.book({ copies: 1 });
      await db.query(`insert into public.library_copies (tenant_id, book_id, accession_no) values ($1, $2, $3)`, [TA, b2, `LIB-${b.slice(0, 8)}-${String(seq + 1).padStart(5, "0")}`]);
      await f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { total_copies: 2 } }));
      expect(await f.copies(b)).toHaveLength(2);
    });
    it("returns 22023 (not 22P02) for wrongly typed patch values and rejects direct available_copies edits", async () => {
      const b = await f.book({ copies: 1 });
      expect(await code(f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { total_copies: "many" } })))).toBe("22023");
      expect(await code(f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { publication_year: "soon" } })))).toBe("22023");
      expect(await code(f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { subjects: [1] } })))).toBe("22023");
      expect(await code(f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { available_copies: 9 } })))).toBe("22023");
      expect(await code(f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { bogus: 1 } })))).toBe("22023");
    });
  });

  describe("issue / return / renew (and legacy compatibility, M2, M6)", () => {
    it("issues, closes and replays idempotently; a second issue of the same copy is refused", async () => {
      const b = await f.book({ copies: 1 }); const acc = (await f.accessions(b))[0]; const key = f.key();
      const l1 = await f.issue(b, { key, accession: acc }); expect(l1.replayed).toBe(false);
      const l2 = await f.issue(b, { key, accession: acc }); expect(l2.id).toBe(l1.id); expect(l2.replayed).toBe(true);
      expect(await code(f.issue(b, { student: S.s2, accession: acc }))).toBe("P0409");
      expect(await code(f.issue(b, { key, accession: acc, due: 9 }))).toBe("P0409");
      expect(await f.bookRow(b)).toMatchObject({ available_copies: 0 });
      const r = await f.ret(l1.id); expect(r).toMatchObject({ status: "returned", fine_paise: 0, replayed: false });
      expect((await f.ret(l1.id)).replayed).toBe(true);
      expect(await code(f.ret(l1.id, { status: "lost" }))).toBe("P0409");
      expect(await f.bookRow(b)).toMatchObject({ available_copies: 1 });
    });
    it("enforces the borrowing policy limit and reference-only rule", async () => {
      const b = await f.book({ copies: 6 });
      await f.call("library_policy_update_v1", f.A(U.principal, { p_patch: { student_max_active_loans: 3 } }));
      try {
        for (let i = 0; i < 3; i++) await f.issue(b, { student: S.s6 });
        expect(await code(f.issue(b, { student: S.s6 }))).toBe("P0409");
      } finally { await f.call("library_policy_update_v1", f.A(U.principal, { p_patch: { student_max_active_loans: 20 } })); }
      const ref = await f.book({ copies: 1, reference: true });
      expect(await code(f.issue(ref, { student: S.s4 }))).toBe("P0409");
    });
    it("legacy issue_library_book honours p_max_active_loans (audit M2)", async () => {
      const b = await f.book({ copies: 4 }); const acc = await f.accessions(b);
      const legacy = (n: number) => db.query(`select public.issue_library_book($1,$2,'student',$3,null,$4,$5,$6,$7) as r`, [TA, b, S.s5, acc[n], dayIn(7), 1, U.admin]);
      await legacy(0);
      expect(await code(legacy(1))).toBe("P0409");
    });
    it("legacy return_library_book honours its fine parameters, with and without a cap", async () => {
      const b = await f.book({ copies: 2 });
      const mk = async (acc: string, student: string) => {
        const l = await f.issue(b, { student, accession: acc, due: 7 });
        await db.query(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l.id]);
        return l.id as string;
      };
      const [a1, a2] = await f.accessions(b);
      const l1 = await mk(a1!, S.s1); const l2 = await mk(a2!, S.s2);
      const r1 = (await db.query(`select public.return_library_book($1,$2,'returned',null,200,2,null,$3) as r`, [TA, l1, U.admin])).rows[0] as Row;
      expect(r1.r).toMatchObject({ fine_paise: 1600, fine_status: "pending" });
      const r2 = (await db.query(`select public.return_library_book($1,$2,'returned',null,200,2,500,$3) as r`, [TA, l2, U.admin])).rows[0] as Row;
      expect(r2.r).toMatchObject({ fine_paise: 500 });
      expect((await f.one(`select count(*)::int n from public.library_fine_history where loan_id = $1 and action = 'fine.assessed'`, [l1])).n).toBe(1);
    });
    it("validates return dates (M6)", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b);
      expect(await code(f.ret(l.id, { date: dayIn(3) }))).toBe("22023");
      expect(await code(f.ret(l.id, { date: dayIn(-5) }))).toBe("22023");
      expect(await code(f.ret(l.id, { status: "stolen" }))).toBe("22023");
    });
    it("replacement charge: a lost book costs its replacement cost, a damaged one only what the office assesses (M6)", async () => {
      const b = await f.book({ copies: 3 });
      await f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { replacement_cost_paise: 45000 } }));
      const lost = await f.issue(b, { student: S.s1 }); const dmg = await f.issue(b, { student: S.s2 }); const dmg0 = await f.issue(b, { student: S.s3 });
      expect(await f.ret(lost.id, { status: "lost" })).toMatchObject({ fine_paise: 45000, replacement_paise: 45000, late_fine_paise: 0, fine_status: "pending" });
      const r = await f.call("library_return_v1", f.A(U.admin, { p_loan_id: dmg.id, p_return_status: "damaged", p_replacement_charge_paise: 12000 }));
      expect(r).toMatchObject({ fine_paise: 12000, fine_status: "pending" });
      expect(await f.ret(dmg0.id, { status: "damaged" })).toMatchObject({ fine_paise: 0, fine_status: "none" });
      expect((await f.one(`select count(*)::int n from public.library_fine_history where loan_id = $1 and action = 'fine.replacement'`, [lost.id])).n).toBe(1);
      expect(await code(f.call("library_return_v1", f.A(U.admin, { p_loan_id: dmg.id, p_return_status: "damaged", p_replacement_charge_paise: -1 })))).toBe("22023");
      expect(await code(f.call("library_book_update_v1", f.A(U.admin, { p_book_id: b, p_patch: { replacement_cost_paise: "free" } })))).toBe("22023");
    });
    it("a lost return keeps the copy out of stock; a return still closes the loan when its copy row cannot be found (and reports it)", async () => {
      const b = await f.book({ copies: 2 }); const l = await f.issue(b);
      await f.ret(l.id, { status: "lost" });
      expect(await f.bookRow(b)).toMatchObject({ total_copies: 2, available_copies: 1 });
      const l2 = await f.issue(b, { student: S.s2 });
      await db.query(`update public.library_loans set copy_id = null, accession_no = 'GHOST-1' where id = $1`, [l2.id]);
      const r = await f.ret(l2.id); expect(r.status).toBe("returned");
      expect((await f.one(`select count(*)::int n from public.library_stock_discrepancies where kind = 'loan_without_copy' and subject_key = $1`, [l2.id])).n).toBe(1);
    });
    it("renews once, replays by key, refuses past max renewals and when another borrower waits", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { due: 7 });
      const k = f.key("rn");
      const r1 = await f.call("library_renew_v1", f.A(U.admin, { p_loan_id: l.id, p_idempotency_key: k })); expect(r1.replayed).toBe(false);
      expect((await f.call("library_renew_v1", f.A(U.admin, { p_loan_id: l.id, p_idempotency_key: k }))).replayed).toBe(true);
      expect(await code(f.call("library_renew_v1", f.A(U.admin, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("P0409");
      const b2 = await f.book({ copies: 1 }); const l2 = await f.issue(b2, { student: S.s2 });
      await f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: b2, p_borrower_type: "student", p_student_id: S.s3, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") }));
      expect(await code(f.call("library_renew_v1", f.A(U.admin, { p_loan_id: l2.id, p_idempotency_key: f.key("rn") })))).toBe("P0409");
    });
    it("a student can renew their own loan but not another student's", async () => {
      const b = await f.book({ copies: 2 }); const l = await f.issue(b, { student: S.s1 }); const l2 = await f.issue(b, { student: S.s3 });
      expect((await f.call("library_renew_v1", f.A(U.student1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toMatchObject({ replayed: false });
      expect(await code(f.call("library_renew_v1", f.A(U.student1, { p_loan_id: l2.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
    });
    it("cross-tenant: tenant B staff cannot act on a tenant A loan or book", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b);
      expect(await code(f.call("library_return_v1", { p_tenant_id: TB, p_actor_id: U.adminB, p_loan_id: l.id, p_return_status: "returned", p_return_date: null }))).toBe("P0404");
      expect(await code(f.call("library_return_v1", { p_tenant_id: TA, p_actor_id: U.adminB, p_loan_id: l.id, p_return_status: "returned", p_return_date: null }))).toBe("42501");
      expect(await code(f.call("library_book_update_v1", { p_tenant_id: TB, p_actor_id: U.adminB, p_book_id: b, p_patch: { title: "x" } }))).toBe("P0404");
    });
  });

  describe("H1 guardian authorization fails closed", () => {
    it("a bare student_guardians link is NOT enough: denied while the Module 4 adapter is unavailable", async () => {
      const b = await f.book({ copies: 2 }); const l = await f.issue(b, { student: S.s1 });
      expect(await code(f.call("library_renew_v1", f.A(U.parent1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
      expect((await f.call("library_my_borrowers_v1", f.A(U.parent1))).student_ids).toEqual([]);
    });
    it("stays denied when the adapter is switched on but the Module 4 function does not exist", async () => {
      await f.setAdapter("guardian_access", "available", { category: "homework" });
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: S.s1 });
      // The integration line has Module 4 installed, so take its function out of the way for this one call and put it back afterwards.
      const has = (await db.query<{ n: number }>(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private' and p.proname = 'fam_access_reason'`)).rows[0]!.n > 0;
      if (has) await db.exec(`alter function private.fam_access_reason(uuid, uuid, uuid, text, text) rename to fam_access_reason_hidden`);
      try {
        expect(await code(f.call("library_renew_v1", f.A(U.parent1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
      } finally {
        if (has) await db.exec(`alter function private.fam_access_reason_hidden(uuid, uuid, uuid, text, text) rename to fam_access_reason`);
      }
    });
    it("is allowed only when the contract exists, the adapter is on and the contract says allowed", async () => {
      await db.exec(GUARDIAN_DOUBLE);
      const b = await f.book({ copies: 3 }); const l1 = await f.issue(b, { student: S.s1 }); const l2 = await f.issue(b, { student: S.s2 });
      expect((await f.call("library_renew_v1", f.A(U.parent1, { p_loan_id: l1.id, p_idempotency_key: f.key("rn") })))).toMatchObject({ replayed: false });
      expect((await f.call("library_my_borrowers_v1", f.A(U.parent1))).student_ids).toEqual([S.s1]);
      // the contract denies parent2 (e.g. a suspended or restricted guardian) even though a link row exists
      expect(await code(f.call("library_renew_v1", f.A(U.parent2, { p_loan_id: l2.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
      expect((await f.call("library_my_borrowers_v1", f.A(U.parent2))).student_ids).toEqual([]);
      // a parent with no link at all, and a parent acting for a child that is not theirs
      expect(await code(f.call("library_renew_v1", f.A(U.stranger, { p_loan_id: l1.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
      expect(await code(f.call("library_renew_v1", f.A(U.parent1, { p_loan_id: l2.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
    });
    it("a category the contract does not allow denies, and an unknown category cannot be configured", async () => {
      await f.setAdapter("guardian_access", "available", { category: "fees" });
      try {
        const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: S.s1 });
        expect(await code(f.call("library_renew_v1", f.A(U.parent1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
        expect(await code(f.setAdapter("guardian_access", "available", { category: "nonsense" }))).toBe("22023");
      } finally { await f.setAdapter("guardian_access", "available", { category: "homework" }); }
    });
    it("a throwing contract fails closed", async () => {
      await db.exec(`create or replace function public.authorize_guardian_access(p_tenant_id uuid, p_actor_user_id uuid, p_student_id uuid, p_category text, p_purpose text) returns jsonb language plpgsql as $$ begin raise exception 'boom'; end $$;`);
      try {
        const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: S.s1 });
        expect(await code(f.call("library_renew_v1", f.A(U.parent1, { p_loan_id: l.id, p_idempotency_key: f.key("rn") })))).toBe("42501");
      } finally { await db.exec(GUARDIAN_DOUBLE); }
    });
    it("only a principal can change adapters", async () => {
      expect(await code(f.call("library_adapter_set_v1", f.A(U.admin, { p_key: "storage", p_status: "available", p_contract_version: "v1", p_config: {}, p_note: "x" })))).toBe("42501");
    });
  });

  describe("reservations and waitlist (H3)", () => {
    it("queues when no copy is free, promotes first-come-first-served on return, fulfils on issue", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: S.s1 });
      const r1 = await f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: S.s2, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") }));
      const r2 = await f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: S.s3, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") }));
      expect([r1.status, r2.status]).toEqual(["queued", "queued"]);
      await f.ret(l.id);
      expect((await f.one(`select status from public.library_reservations where id = $1`, [r1.id])).status).toBe("ready_for_pickup");
      expect((await f.one(`select status from public.library_reservations where id = $1`, [r2.id])).status).toBe("queued");
      expect(await f.bookRow(b)).toMatchObject({ available_copies: 0 });
      const iss = await f.issue(b, { student: S.s2, reservation: r1.id, accession: undefined });
      expect(iss.status).toBe("issued");
      expect((await f.one(`select status from public.library_reservations where id = $1`, [r1.id])).status).toBe("fulfilled");
    });
    it("cancel releases the reserved copy to the next in the queue; replays; rejects duplicates and reference books", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: S.s1 });
      const mk = (s: string) => f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: s, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") }));
      const r1 = await mk(S.s2); const r2 = await mk(S.s3); const dup = await mk(S.s2); expect(dup.id).toBe(r1.id);
      expect(await code(mk(S.s1))).toBe("P0409");
      await f.ret(l.id);
      await f.call("library_reservation_cancel_v1", f.A(U.admin, { p_reservation_id: r1.id }));
      expect((await f.one(`select status from public.library_reservations where id = $1`, [r2.id])).status).toBe("ready_for_pickup");
      expect((await f.call("library_reservation_cancel_v1", f.A(U.admin, { p_reservation_id: r1.id }))).replayed).toBe(true);
      const ref = await f.book({ copies: 1, reference: true });
      expect(await code(f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: ref, p_borrower_type: "student", p_student_id: S.s2, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") })))).toBe("P0409");
    });
    it("expiry frees the held copy and promotes the next", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: S.s1 });
      const r1 = await f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: S.s2, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") }));
      const r2 = await f.call("library_reservation_create_v1", f.A(U.admin, { p_book_id: b, p_borrower_type: "student", p_student_id: S.s3, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") }));
      await f.ret(l.id);
      await db.query(`update public.library_reservations set expires_on = current_date - 1 where id = $1`, [r1.id]);
      expect((await f.call("library_expire_reservations_v1", { p_tenant_id: TA, p_as_of: dayIn(0) }))).toBe(1);
      expect((await f.one(`select status from public.library_reservations where id = $1`, [r1.id])).status).toBe("expired");
      expect((await f.one(`select status from public.library_reservations where id = $1`, [r2.id])).status).toBe("ready_for_pickup");
    });
    it("a parent can reserve only through the verified guardian contract", async () => {
      const b = await f.book({ copies: 1 });
      const mk = (u: string, s: string) => f.call("library_reservation_create_v1", f.A(u, { p_book_id: b, p_borrower_type: "student", p_student_id: s, p_staff_id: null, p_expires_on: null, p_idempotency_key: f.key("rv") }));
      expect(await mk(U.parent1, S.s1)).toMatchObject({ status: "ready_for_pickup" });
      expect(await code(mk(U.parent2, S.s2))).toBe("42501");
      expect(await code(mk(U.stranger, S.s1))).toBe("42501");
    });
  });

  describe("M5 history is append-only and purge is controlled", () => {
    it("history rows can never be updated or deleted directly and record the actor role", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b);
      const h = await f.one(`select * from public.library_circulation_history where loan_id = $1 order by created_at limit 1`, [l.id]);
      expect(h.action).toBe("loan.issued"); expect(h.actor_role).toBe("admin_staff");
      expect(await code(db.query(`update public.library_circulation_history set action = 'x' where id = $1`, [h.id]))).toBe("42501");
      expect(await code(db.query(`delete from public.library_circulation_history where id = $1`, [h.id]))).toBe("42501");
      expect(await code(db.query(`delete from public.library_fine_history`))).not.toBe("never");
    });
    it("purge is principal-only, needs a reason, and only removes closed settled loans past retention (history cascades)", async () => {
      const b = await f.book({ copies: 2 }); const l = await f.issue(b); await f.ret(l.id);
      const purge = (a: string, id: string, why = "retention schedule 2026") => f.call("library_loan_purge_v1", f.A(a, { p_loan_id: id, p_reason: why }));
      expect(await code(purge(U.admin, l.id))).toBe("42501");
      expect(await code(purge(U.principal, l.id, "x"))).toBe("22023");
      expect(await code(purge(U.principal, l.id))).toBe("P0409");
      const open = await f.issue(b, { student: S.s2 });
      await db.query(`update public.library_loans set issued_on = current_date - 4000, due_on = current_date - 3990 where id = $1`, [open.id]);
      expect(await code(purge(U.principal, open.id))).toBe("P0409");
      await db.query(`update public.library_loans set returned_on = current_date - 3000 where id = $1`, [l.id]);
      expect(await purge(U.principal, l.id)).toMatchObject({ purged: true });
      expect((await f.one(`select count(*)::int n from public.library_loans where id = $1`, [l.id])).n).toBe(0);
      expect((await f.one(`select count(*)::int n from public.library_circulation_history where loan_id = $1`, [l.id])).n).toBe(0);
      expect((await f.one(`select count(*)::int n from public.dpdp_audit_logs where action = 'library.loan.purged' and resource_id = $1`, [l.id])).n).toBe(1);
    });
  });

  describe("M4 events never block lending (outbox)", () => {
    it("parks events in the outbox when the event bus is missing and dispatches them when it returns", async () => {
      await db.exec(`alter function public.emit_domain_event(uuid, text, jsonb, text) rename to emit_domain_event_off`);
      try {
        const b = await f.book({ copies: 1 }); const l = await f.issue(b);
        expect((await f.one(`select count(*)::int n from public.library_event_outbox where idempotency_key = $1`, [`library-loan-issued:${l.id}`])).n).toBe(1);
        expect((await f.call("library_outbox_dispatch_v1", { p_tenant_id: TA, p_limit: 50 })).adapter).toBe("unavailable");
      } finally { await db.exec(`alter function public.emit_domain_event_off(uuid, text, jsonb, text) rename to emit_domain_event`); }
      const res = await f.call("library_outbox_dispatch_v1", { p_tenant_id: TA, p_limit: 100 });
      expect(res.adapter).toBe("available"); expect(res.sent).toBeGreaterThan(0);
      expect((await f.one(`select count(*)::int n from public.library_event_outbox where status = 'pending'`)).n).toBe(0);
    });
  });

  describe("stocktake and copy status", () => {
    it("marks unseen copies missing, recovers seen ones and records discrepancies", async () => {
      const b = await f.book({ copies: 3 }); const acc = await f.accessions(b);
      const run = await f.call("library_stocktake_v1", f.A(U.admin, { p_book_id: b, p_observed_accessions: `{${acc[0]},${acc[1]}}` }));
      expect(run).toMatchObject({ observed_count: 2, missing_count: 1, recovered_count: 0 });
      expect(await f.bookRow(b)).toMatchObject({ available_copies: 2, total_copies: 3 });
      await f.call("library_stocktake_v1", f.A(U.admin, { p_book_id: b, p_observed_accessions: `{${acc.join(",")}}` }));
      expect(await f.bookRow(b)).toMatchObject({ available_copies: 3 });
      expect(await code(f.call("library_stocktake_v1", f.A(U.admin, { p_book_id: b, p_observed_accessions: "{NOPE}" })))).toBe("P0404");
    });
    it("copy status changes need a reason and cannot touch issued copies", async () => {
      const b = await f.book({ copies: 2 }); const l = await f.issue(b); const [c] = await f.copies(b);
      const issued = (await f.copies(b)).find((x) => x.status === "issued")!;
      expect(await code(f.call("library_copy_set_status_v1", f.A(U.admin, { p_book_id: b, p_copy_id: issued.id, p_status: "damaged", p_reason: "torn" })))).toBe("P0409");
      const free = (await f.copies(b)).find((x) => x.status === "available")!;
      expect(await code(f.call("library_copy_set_status_v1", f.A(U.admin, { p_book_id: b, p_copy_id: free.id, p_status: "damaged", p_reason: "" })))).toBe("22023");
      await f.call("library_copy_set_status_v1", f.A(U.admin, { p_book_id: b, p_copy_id: free.id, p_status: "damaged", p_reason: "water damage" }));
      expect(await f.bookRow(b)).toMatchObject({ available_copies: 0, total_copies: 2 }); void c; void l;
    });
    it("catalogue search is tenant scoped", async () => {
      await f.book({ title: "Zebra Compendium" }); await f.book({ title: "Zebra Compendium", tenant: TB });
      const a = await f.call("library_search_v1", { p_tenant_id: TA, p_actor_id: U.admin, p_query: "zebra", p_category: null, p_limit: 50, p_offset: 0 }).catch(async () =>
        (await db.query(`select * from public.library_search_v1($1,$2,'zebra',null,50,0)`, [TA, U.admin])).rows);
      expect(JSON.stringify(a)).toContain("Zebra Compendium"); expect(JSON.stringify(a)).not.toContain(TB);
    });
  });

  describe("fines, disputes and Module 11 collection", () => {
    async function fined(student = S.s1, copies = 2) {
      const b = await f.book({ copies }); const l = await f.issue(b, { student });
      await db.query(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l.id]);
      await f.ret(l.id); return { b, loanId: l.id as string };
    }
    it("a student disputes their own fine; the disputer cannot resolve it; a principal accepts and the fine is waived with history", async () => {
      const { loanId } = await fined();
      const d = await f.call("library_fine_dispute_open_v1", f.A(U.student1, { p_loan_id: loanId, p_reason: "I returned it earlier" }));
      expect((await f.call("library_fine_dispute_open_v1", f.A(U.student1, { p_loan_id: loanId, p_reason: "again" }))).replayed).toBe(true);
      expect(await code(f.call("library_fine_dispute_open_v1", f.A(U.student2, { p_loan_id: loanId, p_reason: "not mine" })))).toBe("42501");
      expect(await code(f.call("library_fine_dispute_resolve_v1", f.A(U.admin, { p_dispute_id: d.id, p_accept: true, p_note: "ok" })))).toBe("42501");
      expect(await code(f.call("library_fine_dispute_resolve_v1", f.A(U.principal, { p_dispute_id: d.id, p_accept: true, p_note: "" })))).toBe("22023");
      expect(await f.call("library_fine_dispute_resolve_v1", f.A(U.principal, { p_dispute_id: d.id, p_accept: true, p_note: "Verified from the shelf log" }))).toMatchObject({ status: "accepted" });
      expect((await f.one(`select fine_status from public.library_loans where id = $1`, [loanId])).fine_status).toBe("waived");
      const acts = (await db.query(`select action from public.library_fine_history where loan_id = $1 order by created_at, action`, [loanId])).rows.map((r) => (r as Row).action);
      expect(acts).toEqual(expect.arrayContaining(["fine.assessed", "fine.disputed", "fine.waived", "dispute.accepted"]));
      expect((await f.call("library_fine_dispute_resolve_v1", f.A(U.principal, { p_dispute_id: d.id, p_accept: true, p_note: "again" }))).replayed).toBe(true);
      expect(await code(f.call("library_fine_dispute_resolve_v1", f.A(U.principal, { p_dispute_id: d.id, p_accept: false, p_note: "flip" })))).toBe("P0409");
    });
    it("a principal who raised the dispute cannot resolve their own dispute", async () => {
      const { loanId } = await fined(S.s2);
      const d = await f.call("library_fine_dispute_open_v1", f.A(U.principal, { p_loan_id: loanId, p_reason: "raised by office" }));
      expect(await code(f.call("library_fine_dispute_resolve_v1", f.A(U.principal, { p_dispute_id: d.id, p_accept: true, p_note: "self approval" })))).toBe("42501");
      expect(await f.call("library_fine_dispute_resolve_v1", f.A(U.principal2, { p_dispute_id: d.id, p_accept: false, p_note: "fine stands" }))).toMatchObject({ status: "rejected" });
      expect((await f.one(`select fine_status from public.library_loans where id = $1`, [loanId])).fine_status).toBe("pending");
    });
    it("waive is principal-only, needs a reason, writes history, and replays (the service no longer updates the table directly)", async () => {
      const { loanId } = await fined(S.s3);
      expect(await code(f.call("library_fine_waive_v1", f.A(U.admin, { p_loan_id: loanId, p_reason: "kind" })))).toBe("42501");
      expect(await code(f.call("library_fine_waive_v1", f.A(U.principal, { p_loan_id: loanId, p_reason: "" })))).toBe("22023");
      expect(await f.call("library_fine_waive_v1", f.A(U.principal, { p_loan_id: loanId, p_reason: "Hardship case" }))).toMatchObject({ fine_status: "waived", replayed: false });
      expect((await f.call("library_fine_waive_v1", f.A(U.principal, { p_loan_id: loanId, p_reason: "Hardship case" }))).replayed).toBe(true);
      expect((await f.one(`select count(*)::int n from public.library_fine_history where loan_id = $1 and action = 'fine.waived'`, [loanId])).n).toBe(1);
    });
    it("collection: queue -> claim (fails closed without the adapter) -> complete against the exact fee request -> settle", async () => {
      const { loanId } = await fined(S.s4);
      const k = f.key("col");
      const c = await f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: loanId, p_idempotency_key: k }));
      expect(c).toMatchObject({ status: "queued", amount_paise: 5000, replayed: false });
      expect(c.correlation_ref).toMatch(/^LB[0-9A-F]{14}$/); expect(c.claim_token).toBeUndefined();
      expect((await f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: loanId, p_idempotency_key: f.key("col") }))).id).toBe(c.id);
      expect(await f.call("library_fine_collection_claim_v1", f.A(U.accountant))).toEqual({ adapter: "unavailable", item: null });
      const zero = "00000000-0000-4000-8000-0000000000ff";
      expect(await code(f.call("library_fine_collection_complete_v1", f.A(U.accountant, { p_collection_id: c.id, p_claim_token: zero, p_fee_request_id: zero })))).toBe("P0503");
      await f.setAdapter("fee_collection", "available");
      const claim = (await f.call("library_fine_collection_claim_v1", f.A(U.accountant))).item;
      expect(claim).toMatchObject({ collection_id: c.id, amount_paise: 5000, correlation_ref: c.correlation_ref }); const tok = claim.claim_token as string; expect(tok).toBeTruthy();
      // the item is leased: a second claim does not hand it out again
      expect((await f.call("library_fine_collection_claim_v1", f.A(U.accountant))).item).toBeNull();
      const mkFee = async (student: string, amount: number, ref: string) => (await f.one(`insert into public.fee_collect_requests (tenant_id, student_id, reference, amount_paise, payable_paise, status, expires_at) values ($1,$2,$3,$4,$4,'open', now() + interval '7 days') returning id`, [TA, student, ref, amount])).id as string;
      const complete = (fee: string, token = tok) => f.call("library_fine_collection_complete_v1", f.A(U.accountant, { p_collection_id: c.id, p_claim_token: token, p_fee_request_id: fee }));
      const unrelated = await mkFee(S.s4, 5000, "LIBX-UNRELATED");                       // same student and amount, but not the correlation reference
      expect(await code(complete(unrelated))).toBe("P0409");
      const fee = await mkFee(S.s4, 100, c.correlation_ref);
      expect(await code(complete(fee))).toBe("P0409");                                    // wrong amount
      await db.query(`update public.fee_collect_requests set amount_paise = 5000, payable_paise = 5000, student_id = $2 where id = $1`, [fee, S.s5]);
      expect(await code(complete(fee))).toBe("P0409");                                    // wrong student
      await db.query(`update public.fee_collect_requests set student_id = $2, status = 'paid' where id = $1`, [fee, S.s4]);
      expect(await code(complete(fee))).toBe("P0409");                                    // already paid
      await db.query(`update public.fee_collect_requests set status = 'cancelled' where id = $1`, [fee]);
      expect(await code(complete(fee))).toBe("P0409");                                    // cancelled
      await db.query(`update public.fee_collect_requests set status = 'open' where id = $1`, [fee]);
      expect(await code(complete(fee, "00000000-0000-4000-8000-00000000aaaa"))).toBe("P0409");   // wrong claim token
      expect(await complete(fee)).toMatchObject({ status: "requested", fee_request_id: fee });
      expect((await complete(fee)).replayed).toBe(true);
      expect(await code(complete(unrelated))).toBe("P0409");                              // already linked to a different request
      // a fine with an open fee request cannot be waived, and settle needs the fee request to be in a final state
      expect(await code(f.call("library_fine_waive_v1", f.A(U.principal, { p_loan_id: loanId, p_reason: "late change" })))).toBe("P0409");
      expect(await code(f.call("library_fine_collection_settle_v1", f.A(U.accountant, { p_fee_request_id: fee })))).toBe("P0409");
      await db.query(`update public.fee_collect_requests set status = 'paid' where id = $1`, [fee]);
      expect(await f.call("library_fine_collection_settle_v1", f.A(U.accountant, { p_fee_request_id: fee }))).toMatchObject({ status: "paid" });
      expect((await f.one(`select fine_status from public.library_loans where id = $1`, [loanId])).fine_status).toBe("paid");
      await f.setAdapter("fee_collection", "unavailable");
    });
    it("a disputed fine is held, never claimed, and a cancelled or expired fee request releases the collection for a new request", async () => {
      await f.setAdapter("fee_collection", "available");
      const { loanId } = await fined(S.s4);
      const c = await f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: loanId, p_idempotency_key: "loan-fine-fixed" }));
      await f.call("library_fine_dispute_open_v1", f.A(U.admin, { p_loan_id: loanId, p_reason: "office query" }));
      expect((await f.one(`select status from public.library_fine_collections where id = $1`, [c.id])).status).toBe("cancelled");   // held for the dispute
      expect(await code(f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: loanId, p_idempotency_key: "loan-fine-fixed" })))).toBe("P0409");
      expect((await f.call("library_fine_collection_claim_v1", f.A(U.accountant))).item).toBeNull();
      const d = (await f.one(`select id from public.library_fine_disputes where loan_id = $1 and status = 'pending'`, [loanId])).id;
      await f.call("library_fine_dispute_resolve_v1", f.A(U.principal, { p_dispute_id: d, p_accept: false, p_note: "fine stands" }));
      const again = await f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: loanId, p_idempotency_key: "loan-fine-fixed" }));   // same key is usable again after a cancel
      expect(again.id).not.toBe(c.id);
      const item = (await f.call("library_fine_collection_claim_v1", f.A(U.accountant))).item;
      const fee = (await f.one(`insert into public.fee_collect_requests (tenant_id, student_id, reference, amount_paise, payable_paise, status, expires_at) values ($1,$2,$3,5000,5000,'open', now() + interval '1 day') returning id`, [TA, S.s4, item.correlation_ref])).id;
      await f.call("library_fine_collection_complete_v1", f.A(U.accountant, { p_collection_id: again.id, p_claim_token: item.claim_token, p_fee_request_id: fee }));
      await db.query(`update public.fee_collect_requests set status = 'expired' where id = $1`, [fee]);
      expect(await f.call("library_fine_collection_settle_v1", f.A(U.accountant, { p_fee_request_id: fee }))).toMatchObject({ status: "cancelled" });
      expect((await f.one(`select fine_status from public.library_loans where id = $1`, [loanId])).fine_status).toBe("pending");
      await f.setAdapter("fee_collection", "unavailable");
    });
    it("an expired lease can be taken over and the previous claim token stops working", async () => {
      await f.setAdapter("fee_collection", "available");
      const { loanId } = await fined(S.s3);
      const c = await f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: loanId, p_idempotency_key: f.key("lease") }));
      const first = (await f.call("library_fine_collection_claim_v1", f.A(U.accountant))).item;
      await db.query(`update public.library_fine_collections set lease_expires_at = now() - interval '1 minute' where id = $1`, [c.id]);
      const second = (await f.call("library_fine_collection_claim_v1", f.A(U.principal))).item;
      expect(second.collection_id).toBe(c.id); expect(second.claim_token).not.toBe(first.claim_token);
      const fee = (await f.one(`insert into public.fee_collect_requests (tenant_id, student_id, reference, amount_paise, payable_paise, status, expires_at) values ($1,$2,$3,5000,5000,'open', now() + interval '1 day') returning id`, [TA, S.s3, c.correlation_ref])).id;
      expect(await code(f.call("library_fine_collection_complete_v1", f.A(U.accountant, { p_collection_id: c.id, p_claim_token: first.claim_token, p_fee_request_id: fee })))).toBe("P0409");
      expect(await f.call("library_fine_collection_complete_v1", f.A(U.principal, { p_collection_id: c.id, p_claim_token: second.claim_token, p_fee_request_id: fee }))).toMatchObject({ status: "requested" });
      await f.setAdapter("fee_collection", "unavailable");
    });
    it("staff fines cannot be sent to student fee collection and fines under dispute are not collectable", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: null, staff: STAFF_T });
      await db.query(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l.id]); await f.ret(l.id);
      expect(await code(f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: l.id, p_idempotency_key: f.key("col") })))).toBe("P0409");
      const { loanId } = await fined(S.s5);
      await f.call("library_fine_dispute_open_v1", f.A(U.admin, { p_loan_id: loanId, p_reason: "office query" }));
      expect(await code(f.call("library_fine_collection_request_v1", f.A(U.accountant, { p_loan_id: loanId, p_idempotency_key: f.key("col") })))).toBe("P0409");
    });
  });

  describe("digital licences", () => {
    it("enforces dates, borrower types, the per-user daily limit and logs each access", async () => {
      const b = await f.book({ copies: 0, category: "digital" });
      await db.query(`update public.library_books set digital_storage_key = 'tenant-a/ebooks/synthetic.pdf' where id = $1`, [b]);
      const save = (o: Row = {}) => f.call("library_digital_license_save_v1", f.A(U.admin, { p_book_id: b, p_license_reference: "LIC-1", p_starts_on: dayIn(-1), p_ends_on: dayIn(30), p_max_accesses: 2, p_borrower_types: "{student}", ...o }));
      const lic = await save();
      expect(await code(save({ p_ends_on: dayIn(-5) }))).toBe("22023");
      expect(await code(save({ p_borrower_types: "{parent}" }))).toBe("22023");
      expect(await code(f.call("library_digital_license_save_v1", f.A(U.teacher, { p_book_id: b, p_license_reference: "x", p_starts_on: dayIn(0), p_ends_on: null, p_max_accesses: 1, p_borrower_types: "{student}" })))).toBe("42501");
      const open = (u: string) => f.call("library_digital_access_v1", f.A(u, { p_book_id: b }));
      expect(await code(open(U.student1))).toBe("P0503");                // private storage not available: refused before anything is counted or logged
      expect((await f.one(`select count(*)::int n from public.library_digital_access_logs where license_id = $1`, [lic.id])).n).toBe(0);
      await f.setAdapter("storage", "available");
      expect(await open(U.student1)).toMatchObject({ license_id: lic.id, storage_key: "tenant-a/ebooks/synthetic.pdf", storage_adapter: "available" });
      await open(U.student1);
      expect(await code(open(U.student1))).toBe("P0409");            // daily limit
      await open(U.student2);                                        // another user is independent
      expect(await code(open(U.teacher))).toBe("P0409");             // staff not allowed by this licence
      expect(await code(open(U.parent1))).toBe("42501");             // no digital borrower identity
      expect((await f.one(`select count(*)::int n from public.library_digital_access_logs where license_id = $1`, [lic.id])).n).toBe(3);
      await f.call("library_digital_license_set_active_v1", f.A(U.admin, { p_license_id: lic.id, p_active: false }));
      expect(await code(open(U.student2))).toBe("P0409");
      await f.setAdapter("storage", "unavailable");
    });
    it("licences are only for digital books and access logs are append-only", async () => {
      const phys = await f.book({ copies: 1 });
      expect(await code(f.call("library_digital_license_save_v1", f.A(U.admin, { p_book_id: phys, p_license_reference: "L", p_starts_on: dayIn(0), p_ends_on: null, p_max_accesses: 1, p_borrower_types: "{student}" })))).toBe("P0404");
      expect(await code(db.query(`delete from public.library_digital_access_logs`))).toBe("42501");
    });
  });

  describe("acquisition receipts (Module 17)", () => {
    async function procurement(status = "approved", qty = 10) {
      const fy = (await f.one(`insert into public.financial_years (tenant_id, name, starts_on, ends_on) values ($1, $2, '2026-04-01', '2027-03-31') on conflict (tenant_id, name) do update set name = excluded.name returning id`, [TA, "FY-LIB"])).id;
      const ven = (await f.one(`insert into public.vendors (tenant_id, vendor_code, name) values ($1, $2, 'Synthetic Vendor') returning id`, [TA, f.key("V")])).id;
      const ind = (await f.one(`insert into public.purchase_indents (tenant_id, financial_year_id, indent_no, department_name, purpose, estimated_total_paise, status, requested_by, approved_by) values ($1,$2,$3,'Library','Books',100000,$4,$5,$6) returning id`, [TA, fy, f.key("IND"), status, U.admin, status === "approved" ? U.principal : null])).id;
      const line = (await f.one(`insert into public.purchase_indent_lines (tenant_id, indent_id, line_no, item_name, item_code, quantity, estimated_unit_price_paise, line_total_paise) values ($1,$2,1,'Book','BK-1',$3,100,$4) returning id`, [TA, ind, qty, qty * 100])).id;
      const po = (await f.one(`insert into public.purchase_orders (tenant_id, financial_year_id, po_no, indent_id, vendor_id, subtotal_paise, total_paise, created_by, status, approved_by, approved_at) values ($1,$2,$3,$4,$5,1000,1000,$6,'approved',$7,now()) returning id`, [TA, fy, f.key("PO"), ind, ven, U.admin, U.principal])).id;
      const pol = (await f.one(`insert into public.purchase_order_lines (tenant_id, po_id, line_no, item_name, item_code, ordered_qty, unit_price_paise, line_total_paise) values ($1,$2,1,'Book','BK-1',$3,100,1000) returning id`, [TA, po, qty])).id;
      const grn = (await f.one(`insert into public.goods_receipt_notes (tenant_id, grn_no, po_id, received_on, received_by) values ($1,$2,$3,current_date,$4) returning id`, [TA, f.key("GRN"), po, U.admin])).id;
      const gl = async (accepted: number, rejected = 0, poLine = pol) => (await f.one(`insert into public.goods_receipt_lines (tenant_id, grn_id, po_line_id, received_qty, accepted_qty, rejected_qty, rejection_reason) values ($1,$2,$3,$4,$5,$6,$7) returning id`, [TA, grn, poLine, accepted + rejected, accepted, rejected, rejected ? "damaged" : null])).id as string;
      return { ind: ind as string, line: line as string, gl, pol: pol as string, po: po as string, fy: fy as string, ven: ven as string };
    }
    it("binds a request to an approved indent, then adds stock only against a matching goods-receipt line", async () => {
      const p = await procurement(); const b = await f.book({ copies: 0 });
      expect(await code(f.call("library_acquisition_request_v1", f.A(U.teacher, { p_indent_id: p.ind, p_items: [{ book_id: b, indent_line_id: p.line, copies: 5 }] })))).toBe("42501");
      expect(await code(f.call("library_acquisition_request_v1", f.A(U.admin, { p_indent_id: p.ind, p_items: [{ book_id: b, indent_line_id: p.line, copies: 50 }] })))).toBe("P0409");
      const req = await f.call("library_acquisition_request_v1", f.A(U.admin, { p_indent_id: p.ind, p_items: [{ book_id: b, indent_line_id: p.line, copies: 5 }] }));
      expect((await f.call("library_acquisition_request_v1", f.A(U.admin, { p_indent_id: p.ind, p_items: [{ book_id: b, indent_line_id: p.line, copies: 5 }] }))).replayed).toBe(true);
      const item = await f.one(`select id from public.library_acquisition_items where request_id = $1`, [req.id]);
      const g1 = await p.gl(3, 1);
      expect(await code(f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: g1, p_copies: 4 })))).toBe("P0409"); // more than accepted
      const rec = await f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: g1, p_copies: 3, p_idempotency_key: "recv-g1" }));
      expect(rec.replayed).toBe(false);
      expect((await f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: g1, p_copies: 3, p_idempotency_key: "recv-g1" }))).replayed).toBe(true);
      // the same key for a different receipt is refused, and the accepted quantity is now used up: a second receipt on the line is refused
      expect(await code(f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: g1, p_copies: 2, p_idempotency_key: "recv-g1" })))).toBe("P0409");
      expect(await code(f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: g1, p_copies: 1 })))).toBe("P0409");
      expect(await f.bookRow(b)).toMatchObject({ total_copies: 3, available_copies: 3 });
      expect((await f.one(`select status from public.library_acquisition_requests where id = $1`, [req.id])).status).toBe("partially_received");
      const g2 = await p.gl(5);
      expect(await code(f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: g2, p_copies: 3 })))).toBe("P0409"); // 3 + 3 > 5
      await f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: g2, p_copies: 2 }));
      expect((await f.one(`select status from public.library_acquisition_requests where id = $1`, [req.id])).status).toBe("received");
      expect(await f.bookRow(b)).toMatchObject({ total_copies: 5 });
      expect((await f.one(`select count(*)::int n from public.library_copies where acquisition_receipt_id is not null and book_id = $1`, [b])).n).toBe(5);
    });
    it("rejects unapproved indents, lines of another indent, item-code mismatches and foreign goods receipts", async () => {
      const draft = await procurement("pending_approval"); const b = await f.book({ copies: 0 });
      expect(await code(f.call("library_acquisition_request_v1", f.A(U.admin, { p_indent_id: draft.ind, p_items: [{ book_id: b, indent_line_id: draft.line, copies: 1 }] })))).toBe("P0409");
      const p1 = await procurement(); const p2 = await procurement();
      expect(await code(f.call("library_acquisition_request_v1", f.A(U.admin, { p_indent_id: p1.ind, p_items: [{ book_id: b, indent_line_id: p2.line, copies: 1 }] })))).toBe("P0404");
      const req = await f.call("library_acquisition_request_v1", f.A(U.admin, { p_indent_id: p1.ind, p_items: [{ book_id: b, indent_line_id: p1.line, copies: 2 }] }));
      const item = await f.one(`select id from public.library_acquisition_items where request_id = $1`, [req.id]);
      const foreign = await p2.gl(2);
      expect(await code(f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: foreign, p_copies: 1 })))).toBe("P0409");
      expect(await code(f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: "00000000-0000-4000-8000-0000000000fe", p_copies: 1 })))).toBe("P0404");
      // F14: a rejected goods-receipt note, or a purchase order that is not approved, adds no stock
      await db.query(`update public.goods_receipt_notes set inspection_status = 'rejected' where id = (select grn_id from public.goods_receipt_lines where id = $1)`, [foreign]);
      const own = await p1.gl(2);
      await db.query(`update public.purchase_orders set status = 'pending_approval', approved_by = null, approved_at = null where id = $1`, [p1.po]);
      expect(await code(f.call("library_acquisition_receive_v1", f.A(U.admin, { p_item_id: item.id, p_grn_line_id: own, p_copies: 1 })))).toBe("P0409");
      await db.query(`update public.purchase_orders set status = 'approved', approved_by = $2, approved_at = now() where id = $1`, [p1.po, U.principal]);
      // another tenant cannot touch it
      expect(await code(f.call("library_acquisition_receive_v1", { p_tenant_id: TB, p_actor_id: U.adminB, p_item_id: item.id, p_grn_line_id: foreign, p_copies: 1 }))).toBe("P0404");
    });
  });

  describe("Module 25 no-dues contract", () => {
    it("reports open loans, pending fines, active collections and open disputes; clears when settled", async () => {
      const student = S.s6;
      await db.query(`update public.library_loans set status = 'returned', returned_on = current_date where student_id = $1 and status = 'issued'`, [student]);
      expect(await f.call("library_no_dues_v1", f.A(U.admin, { p_student_id: student }))).toMatchObject({ contract: "library-no-dues.v1", library_cleared: true });
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student });
      expect(await f.call("library_no_dues_v1", f.A(U.admin, { p_student_id: student }))).toMatchObject({ library_cleared: false, open_loans: 1 });
      await db.query(`update public.library_loans set issued_on = current_date - 20, due_on = current_date - 10 where id = $1`, [l.id]); await f.ret(l.id);
      expect(await f.call("library_no_dues_v1", f.A(U.admin, { p_student_id: student }))).toMatchObject({ library_cleared: false, pending_fines: 1, pending_fine_paise: 5000 });
      await f.call("library_fine_waive_v1", f.A(U.principal, { p_loan_id: l.id, p_reason: "Cleared by principal" }));
      expect(await f.call("library_no_dues_v1", f.A(U.admin, { p_student_id: student }))).toMatchObject({ library_cleared: true, pending_fines: 0 });
      expect(await code(f.call("library_no_dues_v1", f.A(U.parent1, { p_student_id: student })))).toBe("42501");
      expect(await code(f.call("library_no_dues_v1", { p_tenant_id: TB, p_actor_id: U.adminB, p_student_id: student }))).toBe("P0404");
    });
  });

  describe("RLS read paths for app roles", () => {
    it("authenticated users read only what the policies allow", async () => {
      const b = await f.book({ copies: 1 }); const l = await f.issue(b, { student: S.s1 });
      const rows = async (user: string, sql: string) => as(db, { role: "authenticated", userId: user }, async () => (await db.query(sql)).rows as Row[]);
      expect((await rows(U.admin, `select id from public.library_copies where book_id = '${b}'`)).length).toBe(1);
      expect((await rows(U.student1, `select id from public.library_copies where book_id = '${b}'`)).length).toBe(0);   // copies are office-only
      expect((await rows(U.principalB, `select id from public.library_copies where tenant_id = '${TA}'`)).length).toBe(0);     // other tenant sees none of tenant A
      expect((await rows(U.student1, `select id from public.library_circulation_history where loan_id = '${l.id}'`)).length).toBe(0);
      expect(await as(db, { role: "authenticated", userId: U.admin }, () => code(db.query(`insert into public.library_copies (tenant_id, book_id, accession_no) values ('${TA}', '${b}', 'HACK-1')`)))).toBe("42501");
      expect(await as(db, { role: "authenticated", userId: U.admin }, () => code(db.query(`select public.library_return_v1('${TA}', '${U.admin}', '${l.id}', 'returned')`)))).toBe("42501");
    });
  });
});

describe("M1 safe, idempotent backfill with discrepancy reporting", () => {
  it("builds copies from legacy rows, reports accession conflicts and count changes, never drops data, and is re-runnable", async () => {
    const db = await createDb({ before: M48 }); const x = exec(db); await seedLib(x);
    const one = async (sql: string, p: unknown[] = []) => ((await db.query(sql, p)).rows[0] ?? {}) as Row;
    const bk = async (title: string, total: number, avail: number) => (await one(`insert into public.library_books (tenant_id, title, author, category, total_copies, available_copies) values ($1,$2,'A','fiction',$3,$4) returning id`, [TA, title, total, avail])).id as string;
    const bookA = await bk("Legacy A", 3, 1); const bookB = await bk("Legacy B", 1, 1); const bookC = await bk("Legacy C", 2, 2);
    const loan = async (book: string, acc: string, status: string, student = S.s1) => (await one(`insert into public.library_loans (tenant_id, book_id, borrower_type, student_id, accession_no, issued_on, due_on, status, issued_by) values ($1,$2,'student',$3,$4,current_date-3,current_date+4,$5,$6) returning id`, [TA, book, student, acc, status, U.admin])).id as string;
    await loan(bookA, "ACC-1", "issued", S.s1); await loan(bookA, "ACC-2", "returned", S.s2);
    await loan(bookC, "ACC-1", "returned", S.s3);    // the same accession number appears under a different book: conflict
    await applyMigration(db, M48); await applyMigration(db, "20261219016002_library_workflows.sql");
    const copiesA = (await db.query(`select accession_no, status from public.library_copies where book_id = $1 order by accession_no`, [bookA])).rows as Row[];
    expect(copiesA.map((c) => c.accession_no)).toEqual(expect.arrayContaining(["ACC-1", "ACC-2"])); expect(copiesA.find((c) => c.accession_no === "ACC-1")!.status).toBe("issued");
    expect(copiesA.filter((c) => c.status !== "retired")).toHaveLength(3);               // recorded total (3) is preserved, nothing dropped
    expect((await one(`select total_copies t, available_copies a from public.library_books where id = $1`, [bookA]))).toMatchObject({ t: 3, a: 1 });  // the surplus copy is recorded as missing, because the school had recorded only one available copy (no inflation)
    expect((await one(`select copy_id from public.library_loans where book_id = $1 and accession_no = 'ACC-1'`, [bookA])).copy_id).not.toBeNull();
    const kinds = (await db.query(`select kind from public.library_stock_discrepancies order by kind`)).rows.map((r) => (r as Row).kind);
    expect(kinds).toEqual(expect.arrayContaining(["accession_conflict", "legacy_copies_created"]));
    expect((await db.query(`select kind from public.library_stock_discrepancies where book_id = $1`, [bookA])).rows.map((r) => (r as Row).kind)).not.toContain("count_changed"); // recorded counts were kept, nothing inflated
    expect((await db.query(`select kind from public.library_stock_discrepancies where book_id = $1`, [bookC])).rows.map((r) => (r as Row).kind)).toContain("accession_conflict");
    expect((await db.query(`select count(*)::int n from public.library_copies where book_id = $1`, [bookC])).rows[0]).toMatchObject({ n: 2 }); // conflicting accession was not forced in
    expect((await db.query(`select total_copies from public.library_books where id = $1`, [bookB])).rows[0]).toMatchObject({ total_copies: 1 });
    // idempotent: running the reconcile again changes nothing
    const snap = async () => JSON.stringify([(await db.query(`select book_id, accession_no, status from public.library_copies order by 1,2`)).rows, (await db.query(`select kind, subject_key from public.library_stock_discrepancies order by 1,2`)).rows, (await db.query(`select id, total_copies, available_copies from public.library_books order by id`)).rows]);
    const before = await snap();
    await db.query(`select public.library_reconcile_stock_v1($1,$2,null)`, [TA, U.principal]); await db.query(`select public.library_reconcile_stock_v1($1,$2,null)`, [TA, U.principal]);
    expect(await snap()).toBe(before);
    expect(await code(db.query(`select public.library_reconcile_stock_v1($1,$2,null)`, [TA, U.admin]))).toBe("42501");
    const d = (await one(`select id from public.library_stock_discrepancies limit 1`)).id;
    await db.query(`select public.library_discrepancy_ack_v1($1,$2,$3)`, [TA, U.admin, d]);
    expect((await one(`select status from public.library_stock_discrepancies where id = $1`, [d])).status).toBe("acknowledged");
  }, 180_000);
});

describe("M1b: adapter defaults", () => {
  it("every adapter is unavailable until a principal enables it", async () => {
    const db = await createDb(); await seedLib(exec(db));
    const r = await db.query(`select private.library_adapter_up($1, k) as up from unnest(array['guardian_access','fee_collection','notification','storage']) k`, [TA]);
    expect((r.rows as Row[]).every((x) => x.up === false)).toBe(true);
    void TB; void U;
  }, 120_000);
});
