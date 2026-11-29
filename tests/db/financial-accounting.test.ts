import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { RpcError, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { ZodError } from "zod";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createFinanceService } from "@/lib/modules/finance/service";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const U = {
  principalA: "10000000-0000-4000-8000-0000000000a1", accountantA: "10000000-0000-4000-8000-0000000000f1", adminStaff: "10000000-0000-4000-8000-0000000000f2",
  teacher: "10000000-0000-4000-8000-0000000000d1", parent: "10000000-0000-4000-8000-0000000000c1", student: "10000000-0000-4000-8000-0000000000e1", principalB: "10000000-0000-4000-8000-0000000000b1",
};
let db: PGlite, rpc: Rpc;
type Any = ReturnType<typeof JSON.parse>;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const one = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await q<T>(sql, p))[0]!;
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const failCode = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; if (e instanceof ApiError) return String(e.status); throw e; } throw new Error("expected failure"); };
const ctx = (tenantId: string, userId: string, role: string) => ({ tenantId, userId, role: role as never });
const principal = ctx(TA, U.principalA, "principal"), accountant = ctx(TA, U.accountantA, "accountant"), adminStaff = ctx(TA, U.adminStaff, "admin_staff"), teacher = ctx(TA, U.teacher, "teacher");
const parent = ctx(TA, U.parent, "parent"), student = ctx(TA, U.student, "student"), principalB = ctx(TB, U.principalB, "principal"), system = ctx(TA, "", "principal");
const NOW = new Date("2026-12-01T05:00:00Z");
let fin: ReturnType<typeof createFinanceService>;
const ids = {} as Record<"fy" | "bankCoa" | "bank" | "student" | "session" | "p1" | "p12" | "jv1" | "rev" | "line1" | "line2" | "line3" | "order1" | "order2" | "order3", string>;
const acc: Record<string, string> = {};

const TABLES = ["financial_years", "accounting_periods", "chart_of_accounts", "accounting_rule_versions", "journal_entries", "journal_entry_lines", "bank_accounts", "bank_statement_imports", "bank_statement_lines", "reconciliation_matches"];
const jv = (date: string, key: string, d: number, c: number, dr = "1110", cr = "3100") => ({ entry_date: date, narration: `test ${key}`, idempotency_key: key, lines: [{ account_code: dr, debit_paise: d }, { account_code: cr, credit_paise: c }] });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db);
  fin = createFinanceService(rpc, { now: () => NOW });
  await db.exec(`
    insert into auth.users (id) values ${Object.values(U).map((u) => `('${u}')`).join(",")};
    insert into public.tenants (id, slug, board, name) values ('${TA}', 'school-a', 'CBSE', 'School A'), ('${TB}', 'school-b', 'CBSE', 'School B');
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${TA}', '${U.principalA}', 'principal', 'active'), ('${TA}', '${U.accountantA}', 'accountant', 'active'), ('${TA}', '${U.adminStaff}', 'admin_staff', 'active'),
      ('${TA}', '${U.teacher}', 'teacher', 'active'), ('${TA}', '${U.parent}', 'parent', 'active'), ('${TA}', '${U.student}', 'student', 'active'), ('${TB}', '${U.principalB}', 'principal', 'active');
  `);
  const actor = { tenantId: TA, userId: U.principalA };
  const academics = createAcademicsService(rpc), sis = createSisService(rpc);
  ids.session = (await academics.create(actor, "session", { name: "2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" })).id as string;
  await academics.activateSession(actor, ids.session);
  const cls = (await academics.create(actor, "class", { name: "Class 1", code: "C1" })).id as string;
  const sec = (await academics.create(actor, "section", { class_id: cls, name: "A" })).id as string;
  ids.student = (await sis.createStudent(actor, { student: { admission_no: "A1", full_name: "Student A1" }, guardian: { full_name: "Parent", phone: "9810000001" }, enrollment: { academic_session_id: ids.session, section_id: sec, roll_no: 1 } })).student.id as string;
}, 240_000);

describe("schema hardening", () => {
  it("enables AND forces RLS, tenant_id NOT NULL, no client writes, no write policies", async () => {
    for (const t of TABLES) {
      expect(await one(`select relrowsecurity, relforcerowsecurity from pg_class where oid='public.${t}'::regclass`), t).toMatchObject({ relrowsecurity: true, relforcerowsecurity: true });
      expect((await one<{ is_nullable: string }>(`select is_nullable from information_schema.columns where table_schema='public' and table_name=$1 and column_name='tenant_id'`, [t])).is_nullable).toBe("NO");
      for (const stmt of [`delete from public.${t}`, `update public.${t} set tenant_id = tenant_id`, `insert into public.${t} (tenant_id) values ('${TA}')`]) expect(await denied(asUser(U.principalA, () => db.query(stmt))), stmt).toBe("42501");
    }
    expect(await q(`select policyname from pg_policies where schemaname='public' and tablename = any($1) and cmd <> 'SELECT'`, [TABLES])).toEqual([]);
  });
  it("every finance SECURITY DEFINER function pins search_path and only service_role can run it", async () => {
    const fns = await q<{ proc: string; cfg: string[] | null; anon: boolean; authed: boolean; svc: boolean }>(`
      select p.oid::regprocedure::text as proc, p.proconfig as cfg, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authed, has_function_privilege('service_role', p.oid, 'execute') as svc
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and (p.proname like 'fin\\_%' or p.proname in ('post_journal_entry', 'reverse_journal_entry'))`);
    expect(fns.length).toBeGreaterThanOrEqual(19);
    for (const f of fns) { expect(f.cfg?.join(","), f.proc).toContain("search_path="); expect(f.anon, f.proc).toBe(false); expect(f.authed, f.proc).toBe(false); expect(f.svc, f.proc).toBe(true); }
  });
});

describe("financial year, periods and chart of accounts", () => {
  it("creates a year with monthly periods and rejects an overlap", async () => {
    const fy = (await fin.years.create(principal, { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31", legal_entity_type: "trust" })) as Any;
    ids.fy = fy.id; expect(fy.periods).toBe(12);
    const years = (await fin.years.list(accountant)) as Any;
    expect(years[0].periods.map((p: Any) => p.period_name).slice(0, 2)).toEqual(["2026-04", "2026-05"]);
    expect(years[0].periods[11]).toMatchObject({ period_name: "2027-03", ends_on: "2027-03-31" });
    expect(await failCode(fin.years.create(principal, { name: "FY dup", starts_on: "2027-01-01", ends_on: "2027-06-30" }))).toBe("P0409");
    await expect(fin.years.create(principal, { name: "bad", starts_on: "2027-01-01", ends_on: "2026-01-01" })).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(fin.years.create(adminStaff, { name: "FY x", starts_on: "2030-04-01", ends_on: "2031-03-31" }))).toBe("42501");
  });
  it("seeds the default chart idempotently, and accounts keep their nature once used", async () => {
    const first = (await fin.accounts.seedDefault(accountant)) as Any;
    expect(first.accounts_created).toBeGreaterThan(25); expect(first.rules_created).toBe(6);
    expect((await fin.accounts.seedDefault(accountant)) as Any).toEqual({ accounts_created: 0, rules_created: 0 });
    const list = (await fin.accounts.list(accountant)) as Any;
    for (const a of list.accounts) acc[a.account_code] = a.id;
    expect(list.accounts.find((a: Any) => a.account_code === "1110").parent_account_id).toBe(acc["1100"]);
    expect(await failCode(fin.accounts.create(accountant, { account_code: "1110", name: "dup", account_type: "asset" }))).toBe("23505");
    const extra = (await fin.accounts.create(accountant, { account_code: "5600", name: "Sports", account_type: "expense", sub_type: "operating_expense" })) as Any;
    expect(extra.normal_balance).toBe("debit"); acc["5600"] = extra.id;
    expect(await denied(db.query(`insert into public.chart_of_accounts (tenant_id, account_code, name, account_type, normal_balance) values ($1,'9999','bad','asset','credit')`, [TA]))).toBe("23514");
    expect(await failCode(fin.accounts.create(teacher, { account_code: "7000", name: "x", account_type: "asset" }))).toBe("42501");
  });
});

describe("journal posting", () => {
  it("posts a balanced entry with a gap-free number, then replays idempotently", async () => {
    const a = (await fin.journals.post(accountant, jv("2026-12-01", "k1", 100_000_000, 100_000_000))) as Any;
    expect(a).toMatchObject({ entry_no: "JV/2026-27/000001", replayed: false }); ids.jv1 = a.entry_id;
    expect(await fin.journals.post(accountant, jv("2026-12-01", "k1", 100_000_000, 100_000_000))).toMatchObject({ entry_id: a.entry_id, replayed: true });
    expect(((await fin.journals.post(accountant, jv("2026-12-02", "k2", 5_000, 5_000))) as Any).entry_no).toBe("JV/2026-27/000002");
    expect((await one<{ n: number }>(`select count(*)::int n from public.journal_entries`)).n).toBe(2);
    expect((await one<{ n: number }>(`select count(*)::int n from public.dpdp_audit_logs where action='finance.journal_posted'`)).n).toBe(2);
  });
  it("rejects unbalanced, single-line, unknown or inactive accounts, and other schools' accounts", async () => {
    const raw = (lines: unknown[], key: string, date = "2026-12-03") => rpc.rpc("post_journal_entry", { p_tenant_id: TA, p_entry_date: date, p_source_type: "manual", p_source_id: null, p_idempotency_key: key, p_narration: "x", p_lines: lines, p_actor_user_id: U.accountantA, p_rule_version_id: null }).then((r) => r.error?.code);
    expect(await raw([{ account_id: acc["1110"], debit_paise: 100, credit_paise: 0 }, { account_id: acc["3100"], debit_paise: 0, credit_paise: 99 }], "u1")).toBe("22023");
    expect(await raw([{ account_id: acc["1110"], debit_paise: 100, credit_paise: 0 }], "u2")).toBe("22023");
    expect(await raw([{ account_id: acc["1110"], debit_paise: 100, credit_paise: 0 }, { account_id: "00000000-0000-4000-8000-00000000dead", debit_paise: 0, credit_paise: 100 }], "u3")).toBe("22023");
    expect(await raw([{ account_id: acc["1110"], debit_paise: 100, credit_paise: 100 }, { account_id: acc["3100"], debit_paise: 0, credit_paise: 0 }], "u4")).toBe("23514");
    await fin.accounts.update(accountant, { id: acc["5600"], is_active: false });
    expect(await raw([{ account_id: acc["5600"], debit_paise: 100, credit_paise: 0 }, { account_id: acc["1110"], debit_paise: 0, credit_paise: 100 }], "u5")).toBe("22023");
    await fin.accounts.create(principalB, { account_code: "1110", name: "B bank", account_type: "asset", sub_type: "bank" });
    const bAcc = (await one<{ id: string }>(`select id from public.chart_of_accounts where tenant_id=$1`, [TB])).id;
    expect(await raw([{ account_id: bAcc, debit_paise: 100, credit_paise: 0 }, { account_id: acc["3100"], debit_paise: 0, credit_paise: 100 }], "u6")).toBe("22023");
    await expect(fin.journals.post(accountant, jv("2026-12-03", "u7", 100, 99))).rejects.toBeInstanceOf(ZodError);
    expect((await one<{ n: number }>(`select count(*)::int n from public.journal_entries`)).n).toBe(2);
  });
  it("only finance staff can post; teachers, parents, students and admin staff cannot", async () => {
    for (const c of [teacher, parent, student, adminStaff]) expect(await failCode(fin.journals.post(c, jv("2026-12-03", `deny-${c.userId}`, 1, 1))), c.role).toBe("42501");
    expect(await failCode(fin.accounts.seedDefault(teacher))).toBe("42501");
  });
  it("respects period status: locked and closed periods refuse postings, no period at all is refused too", async () => {
    const years = (await fin.years.list(principal)) as Any;
    const period = (name: string) => years[0].periods.find((p: Any) => p.period_name === name).id as string;
    ids.p1 = period("2026-05"); ids.p12 = period("2027-03");
    expect(await failCode(fin.setPeriodStatus(accountant, ids.p1, { action: "lock" }))).toBe("42501");
    expect(await failCode(fin.setPeriodStatus(adminStaff, ids.p1, { action: "close" }))).toBe("42501");
    expect(((await fin.setPeriodStatus(principal, ids.p1, { action: "lock" })) as Any).status).toBe("locked");
    expect(await failCode(fin.journals.post(accountant, jv("2026-05-10", "lk", 100, 100)))).toBe("P0416");
    expect(((await fin.setPeriodStatus(principal, ids.p1, { action: "reopen" })) as Any).status).toBe("open");
    expect((await fin.journals.post(accountant, jv("2026-05-10", "lk2", 100, 100))) as Any).toHaveProperty("entry_no");
    await fin.setPeriodStatus(principal, ids.p1, { action: "close" });
    expect(await failCode(fin.journals.post(accountant, jv("2026-05-11", "cl", 100, 100)))).toBe("P0416");
    expect(await failCode(fin.setPeriodStatus(principal, ids.p1, { action: "reopen" }))).toBe("P0409");
    expect(await failCode(fin.journals.post(accountant, jv("2028-01-01", "none", 100, 100)))).toBe("P0416");
    expect(((await one<{ status: string }>(`select status from public.financial_years where id=$1`, [ids.fy])).status)).toBe("closing");
  });
});

describe("immutability", () => {
  it("blocks update and delete of posted entries and lines, even for the database owner", async () => {
    expect(await denied(db.query(`delete from public.journal_entries where id=$1`, [ids.jv1]))).toBe("42501");
    expect(await denied(db.query(`delete from public.journal_entry_lines where journal_entry_id=$1`, [ids.jv1]))).toBe("42501");
    expect(await denied(db.query(`update public.journal_entry_lines set debit_paise = 1 where journal_entry_id=$1 and debit_paise > 0`, [ids.jv1]))).toBe("42501");
    expect(await denied(db.query(`update public.journal_entries set narration = 'edited' where id=$1`, [ids.jv1]))).toBe("42501");
    expect(await denied(db.query(`update public.journal_entries set status = 'reversed' where id=$1`, [ids.jv1]))).toBe("42501");
    expect(await denied(db.query(`truncate public.journal_entry_lines`))).toBe("42501");
    expect(await denied(as(db, { role: "service_role" }, () => db.query(`delete from public.journal_entries`)))).toBe("42501");
    expect((await one<{ narration: string; status: string }>(`select narration, status from public.journal_entries where id=$1`, [ids.jv1]))).toEqual({ narration: "test k1", status: "posted" });
  });
  it("re-checks balance at commit, so a direct unbalanced insert cannot persist", async () => {
    const before = (await one<{ n: number }>(`select count(*)::int n from public.journal_entry_lines`)).n;
    expect(await denied(db.query(`insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_no, account_id, debit_paise) values ($1,$2,9,$3,500)`, [TA, ids.jv1, acc["1110"]]))).toBe("22023");
    expect((await one<{ n: number }>(`select count(*)::int n from public.journal_entry_lines`)).n).toBe(before);
    expect(await denied(db.query(`insert into public.journal_entry_lines (tenant_id, journal_entry_id, line_no, account_id, debit_paise, credit_paise) values ($1,$2,9,$3,5,5)`, [TA, ids.jv1, acc["1110"]]))).toBe("23514");
  });
  it("an account with postings cannot change its type or code", async () => {
    expect(await denied(db.query(`update public.chart_of_accounts set account_type='liability', normal_balance='credit' where id=$1`, [acc["1110"]]))).toBe("22023");
    expect(await denied(db.query(`update public.chart_of_accounts set account_code='9110' where id=$1`, [acc["1110"]]))).toBe("22023");
  });
});

describe("reversal", () => {
  it("is principal-only, mirrors the lines, marks the original, and cannot be repeated", async () => {
    expect(await failCode(fin.journals.reverse(accountant, ids.jv1, { reversal_date: "2026-12-05", reason: "wrong account" }))).toBe("42501");
    expect(await failCode(fin.journals.reverse(adminStaff, ids.jv1, { reversal_date: "2026-12-05", reason: "wrong account" }))).toBe("42501");
    await expect(fin.journals.reverse(principal, ids.jv1, { reversal_date: "2026-12-05", reason: "x" })).rejects.toBeInstanceOf(ZodError);
    const r = (await fin.journals.reverse(principal, ids.jv1, { reversal_date: "2026-12-05", reason: "posted to wrong account" })) as Any;
    ids.rev = r.entry_id; expect(r.reverses_entry_id).toBe(ids.jv1);
    const lines = await q<{ account_id: string; debit_paise: string; credit_paise: string }>(`select account_id, debit_paise, credit_paise from public.journal_entry_lines where journal_entry_id=$1 order by line_no`, [ids.rev]);
    expect(lines.map((l) => [l.account_id, Number(l.debit_paise), Number(l.credit_paise)])).toEqual([[acc["1110"], 0, 100_000_000], [acc["3100"], 100_000_000, 0]]);
    expect((await one<{ status: string }>(`select status from public.journal_entries where id=$1`, [ids.jv1])).status).toBe("reversed");
    expect(await failCode(fin.journals.reverse(principal, ids.jv1, { reversal_date: "2026-12-05", reason: "again" }))).toBe("P0409");
    expect(await failCode(fin.journals.reverse(principal, ids.rev, { reversal_date: "2026-12-06", reason: "undo undo" }))).toBe("P0409");
    expect(await failCode(fin.journals.reverse(principal, (await one<{ id: string }>(`select id from public.journal_entries where idempotency_key='k2'`)).id, { reversal_date: "2026-05-20", reason: "closed period" }))).toBe("P0416");
    expect(await denied(db.query(`update public.journal_entries set status='posted' where id=$1`, [ids.jv1]))).toBe("42501");
    expect((await one<{ n: number }>(`select count(*)::int n from public.dpdp_audit_logs where action='finance.journal_reversed'`)).n).toBe(1);
  });
  it("the ledger still balances after a reversal and the exports are formula-safe", async () => {
    const tb = ((await fin.trialBalance(accountant, { financial_year_id: ids.fy })) as Any).data;
    expect(tb.is_balanced).toBe(true);
    const bank = tb.rows.find((r: Any) => r.account_code === "1110");
    expect(bank.debit_total_paise).toBe(100_000_000 + 5_000 + 100); expect(bank.credit_total_paise).toBe(100_000_000);
    const bs = ((await fin.statement(accountant, { type: "balance_sheet", financial_year_id: ids.fy })) as Any).data;
    expect(bs.is_balanced).toBe(true);
    await fin.journals.post(accountant, { ...jv("2026-12-06", "csv", 7, 7), narration: "=HYPERLINK(\"http://x\")" });
    const led = await fin.ledger(accountant, { from: "2026-12-06", to: "2026-12-06" }, { limit: 100, offset: 0 }, "csv");
    expect(led.csv()).toContain("'=HYPERLINK");
    expect(led.csv()).not.toMatch(/(^|,)=HYPERLINK/m);
    expect((await fin.journals.list(accountant, { financial_year_id: ids.fy }) as Any).total).toBeGreaterThanOrEqual(5);
  });
});

describe("events and revenue intelligence", () => {
  it("posts a payment-captured event once, however often it is replayed", async () => {
    const ev = { type: "fee.payment_captured" as const, source_id: "00000000-0000-4000-8000-0000000000aa", amount_paise: 250_000, entry_date: "2026-12-07", student_id: ids.student };
    const a = await fin.processEvent(system, ev), b = await fin.processEvent(system, ev);
    expect(a).toMatchObject({ posted: true, replayed: false }); expect(b).toMatchObject({ posted: true, replayed: true });
    expect((await one<{ n: number }>(`select count(*)::int n from public.journal_entries where idempotency_key='fee.payment_captured:${ev.source_id}'`)).n).toBe(1);
    expect(await fin.processEvent(system, { ...ev, source_id: "x", type: "fee.refund_processed", amount_paise: 0 })).toMatchObject({ posted: false });
    expect(await failCode(fin.processEvent(ctx(TA, U.teacher, "teacher"), { ...ev, source_id: "00000000-0000-4000-8000-0000000000ab" }))).toBe("42501");
  });
  it("classifies receivables and holds back accounts that are disputed or unreconciled", async () => {
    await db.query(`insert into public.student_invoices (tenant_id, student_id, invoice_no, period_label, due_date, gross_paise) values ($1,$2,'INV-1','T1','2026-10-01',500000)`, [TA, ids.student]);
    await db.query(`insert into public.payment_gateway_orders (tenant_id, student_id, provider, provider_order_id, idempotency_key, amount_paise, status, captured_at) values ($1,$2,'razorpay','ord_unrec','k-unrec',100000,'captured', now())`, [TA, ids.student]);
    let r = ((await fin.receivables(accountant, {})) as Any).data;
    expect(r.accounts).toEqual([expect.objectContaining({ student_id: ids.student, classification: "unreconciled_investigate", send_reminder: false, balance_paise: 500000 })]);
    expect(r.held_back_from_reminders).toBe(1);
    await db.query(`delete from public.payment_gateway_orders where provider_order_id='ord_unrec'`);
    r = ((await fin.receivables(accountant, { as_of: "2026-12-01" })) as Any).data;
    expect(r.accounts[0]).toMatchObject({ classification: "overdue_policy", send_reminder: true }); expect(r.aging["61-90"].balance_paise).toBe(500000);
    const rev = ((await fin.revenueAnalytics(accountant, { from: "2026-11-01", to: "2026-12-01" })) as Any).data;
    expect(rev).toMatchObject({ total_demand_paise: 500000, total_pending_paise: 500000, collection_rate_bps: 0 });
  });
});

describe("bank reconciliation", () => {
  const order = async (no: string, amount: number) => (await one<{ id: string }>(`insert into public.payment_gateway_orders (tenant_id, student_id, provider, provider_order_id, provider_payment_id, idempotency_key, amount_paise, status, captured_at) values ($1,$2,'razorpay',$3,$4,$5,$6,'captured', now()) returning id`, [TA, ids.student, `ord_${no}`, `pay_${no}`, `k-${no}`, amount])).id;
  it("registers a bank account on an asset ledger account only", async () => {
    expect(await failCode(fin.bank.create(accountant, { coa_account_id: acc["4100"], bank_name: "HDFC", account_label: "bad", account_number_last4: "1234" }))).toBe("22023");
    const b = (await fin.bank.create(accountant, { coa_account_id: acc["1110"], bank_name: "HDFC Bank", account_label: "Main current account", account_number_last4: "4321", ifsc: "HDFC0001234" })) as Any;
    ids.bank = b.id;
    expect(await failCode(fin.bank.create(teacher, { coa_account_id: acc["1110"], bank_name: "x", account_label: "y", account_number_last4: "1111" }))).toBe("42501");
    expect(((await fin.bank.list(accountant)) as Any)[0].coa_account_code).toBe("1110");
  });
  it("imports a statement once; the same file twice is refused cleanly", async () => {
    ids.order1 = await order("1", 4_000_000);
    const csv = ["Date,Narration,Chq/Ref No,Withdrawal,Deposit,Balance", "02/12/2026,GATEWAY SETTLEMENT A,,,\"39,764.00\",\"1,39,764.00\"", "02/12/2026,GATEWAY SETTLEMENT B,,,\"39,500.00\",\"1,79,264.00\"", "03/12/2026,NEFT TO VENDOR,UTR9,5000.00,,\"1,74,264.00\"", "03/12/2026,MYSTERY CREDIT,,,\"1,234.00\","].join("\r\n");
    const imp = (await fin.reconciliation.import(accountant, { format: "csv", bank_account_id: ids.bank, filename: "dec.csv", content: csv })) as Any;
    expect(imp.total_lines).toBe(4);
    expect(await failCode(fin.reconciliation.import(accountant, { format: "csv", bank_account_id: ids.bank, filename: "dec-again.csv", content: csv }))).toBe("P0409");
    expect(await failCode(fin.reconciliation.import(principalB, { format: "csv", bank_account_id: ids.bank, filename: "x.csv", content: csv }))).toBe("P0404");
    expect(await failCode(fin.reconciliation.import(teacher, { format: "csv", bank_account_id: ids.bank, filename: "t.csv", content: "Date,Narration,Debit,Credit\r\n2026-12-01,x,,1.00" }))).toBe("42501");
    expect((await one<{ n: number }>(`select count(*)::int n from public.bank_statement_imports`)).n).toBe(1);
    const sameJson = { format: "json" as const, bank_account_id: ids.bank, filename: "j.json", lines: [{ txn_date: "2026-12-04", description: "x", credit_paise: 1_000 }] };
    await fin.reconciliation.import(accountant, sameJson);
    expect(await failCode(fin.reconciliation.import(accountant, { ...sameJson, filename: "renamed.json" }))).toBe("P0409");
  });
  it("matches the net settlement exactly, posts the fee and GST journal, and sends everything else to exceptions", async () => {
    const out = (await fin.reconciliation.match(accountant, { bank_account_id: ids.bank })) as Any;
    expect(out.matched).toBe(1);
    expect(out.exceptions).toBe(4);
    const m = await one<Any>(`select m.*, l.match_status from public.reconciliation_matches m join public.bank_statement_lines l on l.id = m.statement_line_id`);
    expect(m).toMatchObject({ match_mode: "auto_gateway_net", gross_amount_paise: 4000000, settled_amount_paise: 3976400, gateway_fee_paise: 20000, tax_paise: 3600, variance_paise: 0, match_status: "matched" });
    const lines = await q<{ code: string; d: string; c: string }>(`select a.account_code code, l.debit_paise d, l.credit_paise c from public.journal_entry_lines l join public.chart_of_accounts a on a.id=l.account_id where l.journal_entry_id=$1 order by l.line_no`, [m.journal_entry_id]);
    expect(lines.map((l) => [l.code, Number(l.d), Number(l.c)])).toEqual([["1110", 3_976_400, 0], ["5500", 20_000, 0], ["5510", 3_600, 0], ["1120", 0, 4_000_000]]);
    const ex = await q<{ description: string; match_status: string; exception_reason: string }>(`select description, match_status, exception_reason from public.bank_statement_lines where match_status='exception' order by description`);
    expect(ex.map((e) => e.description)).toEqual(expect.arrayContaining(["GATEWAY SETTLEMENT B", "NEFT TO VENDOR", "MYSTERY CREDIT", "x"]));
    expect((await one<{ n: number }>(`select count(*)::int n from public.bank_statement_lines where match_status='matched'`)).n).toBe(1);
    expect(((await fin.reconciliation.match(accountant, { bank_account_id: ids.bank })) as Any).matched).toBe(0);
    expect((await one<{ matched_lines: number; exception_lines: number }>(`select matched_lines, exception_lines from public.bank_statement_imports order by imported_at limit 1`))).toEqual({ matched_lines: 1, exception_lines: 3 });
  });
  it("a person resolves an exception with a mandatory note, and it is audit-logged", async () => {
    ids.order2 = await order("2", 4_000_000); ids.order3 = await order("3", 4_000_000);
    const lns = await q<{ id: string; description: string }>(`select id, description from public.bank_statement_lines where match_status='exception'`);
    ids.line1 = lns.find((l) => l.description === "GATEWAY SETTLEMENT B")!.id; ids.line2 = lns.find((l) => l.description === "MYSTERY CREDIT")!.id; ids.line3 = lns.find((l) => l.description === "NEFT TO VENDOR")!.id;
    const body = { bank_account_id: ids.bank, action: "match", gateway_order_id: ids.order2, gateway_fee_paise: 30_000, tax_paise: 20_000 };
    await expect(fin.reconciliation.resolve(accountant, ids.line1, { ...body, resolution_note: "" })).rejects.toBeInstanceOf(ZodError);
    await expect(fin.reconciliation.resolve(accountant, ids.line1, { ...body, resolution_note: "ok", action: "match", gateway_order_id: undefined })).rejects.toBeInstanceOf(ZodError);
    expect(await failCode(fin.reconciliation.resolve(teacher, ids.line1, { ...body, resolution_note: "checked with bank" }))).toBe("42501");
    expect(await failCode(fin.reconciliation.resolve(accountant, ids.line1, { ...body, gateway_order_id: ids.order1, resolution_note: "already reconciled payment" }))).toBe("P0409");
    const r = (await fin.reconciliation.resolve(accountant, ids.line1, { ...body, resolution_note: "Gateway reported fee 300 + GST 200, confirmed on dashboard" })) as Any;
    expect(r).toMatchObject({ match_status: "matched", variance_paise: 0 });
    const m = await one<Any>(`select * from public.reconciliation_matches where statement_line_id=$1`, [ids.line1]);
    expect(m).toMatchObject({ match_mode: "human_verified", variance_paise: 0, gateway_fee_paise: 30000, tax_paise: 20000 }); expect(m.journal_entry_id).not.toBeNull();
    expect(await failCode(fin.reconciliation.resolve(accountant, ids.line1, { ...body, gateway_order_id: ids.order3, resolution_note: "twice" }))).toBe("P0409");
    // a variance is recorded, not hidden, and no automatic journal is posted for it
    const v = (await fin.reconciliation.resolve(accountant, ids.line2, { bank_account_id: ids.bank, action: "match", gateway_order_id: ids.order3, resolution_note: "short settlement, bank enquiry raised" })) as Any;
    expect(v.variance_paise).toBe(4_000_000 - 123_400);
    expect((await one<Any>(`select journal_entry_id, variance_paise from public.reconciliation_matches where statement_line_id=$1`, [ids.line2]))).toEqual({ journal_entry_id: null, variance_paise: 3876600 });
    expect(((await fin.reconciliation.resolve(accountant, ids.line3, { bank_account_id: ids.bank, action: "ignore", resolution_note: "vendor payment, handled in payables" })) as Any).match_status).toBe("ignored");
    expect((await q(`select 1 from public.dpdp_audit_logs where action='finance.reconciliation_resolved'`)).length).toBe(3);
    expect(await denied(db.query(`insert into public.reconciliation_matches (tenant_id, statement_line_id, gross_amount_paise, settled_amount_paise, match_mode) values ($1,$2,100,100,'auto_exact')`, [TA, ids.line1]))).toBe("23505");
    expect(await denied(db.query(`insert into public.reconciliation_matches (tenant_id, statement_line_id, gross_amount_paise, settled_amount_paise, variance_paise, match_mode) select $1, id, 100, 90, 10, 'auto_exact' from public.bank_statement_lines where match_status='ignored' limit 1`, [TA]))).toBe("23514");
  });
});

describe("role and tenant isolation", () => {
  it("teachers, parents, students and admin staff see no finance rows; principal and accountant do", async () => {
    for (const t of TABLES) {
      expect((await q<{ n: number }>(`select count(*)::int n from public.${t} where tenant_id=$1`, [TA]))[0]!.n, `${t} populated`).toBeGreaterThan(0);
      for (const u of [U.teacher, U.parent, U.student, U.adminStaff]) expect((await asUser(u, () => db.query(`select 1 from public.${t}`))).rows, `${t} as ${u}`).toEqual([]);
      for (const u of [U.principalA, U.accountantA]) expect((await asUser(u, () => db.query(`select 1 from public.${t}`))).rows.length, `${t} as ${u}`).toBeGreaterThan(0);
    }
  });
  it("another school sees none of it and cannot act on it", async () => {
    for (const t of TABLES) {
      const seen = (await asUser(U.principalB, () => db.query(`select tenant_id from public.${t}`))).rows as Array<{ tenant_id: string }>;
      expect(seen.every((r) => r.tenant_id === TB), t).toBe(true);
    }
    expect(await failCode(fin.journals.reverse(principalB, ids.jv1, { reversal_date: "2026-12-05", reason: "not mine" }))).toBe("P0404");
    expect(await failCode(fin.setPeriodStatus(principalB, ids.p12, { action: "lock" }))).toBe("P0404");
    expect(await failCode(fin.trialBalance(principalB, { financial_year_id: ids.fy }))).toBe("P0404");
    expect(await denied(db.query(`insert into public.journal_entries (tenant_id, financial_year_id, period_id, entry_no, entry_date, source_type, idempotency_key, narration) values ($1,$2,$3,'X','2026-12-01','manual','x','x')`, [TB, ids.fy, ids.p12]))).toBe("23503");
    expect(await denied(db.query(`insert into public.bank_accounts (tenant_id, coa_account_id, bank_name, account_label, account_number_last4) values ($1,$2,'x','x','1234')`, [TB, acc["1110"]]))).toBe("23503");
  });
});
