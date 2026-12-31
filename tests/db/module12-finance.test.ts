import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

const T_A = "00000000-0000-4000-8000-00000000000a";
const T_B = "00000000-0000-4000-8000-00000000000b";
const U_PRINCIPAL = "10000000-0000-4000-8000-000000000001";
const U_ACCOUNTANT = "10000000-0000-4000-8000-000000000002";
const U_PARENT = "10000000-0000-4000-8000-000000000003";
const U_B_ADMIN = "10000000-0000-4000-8000-00000000000b";

const FY_A = "20000000-0000-4000-8000-000000000001";
const PERIOD_APR = "21000000-0000-4000-8000-000000000001";
const PERIOD_MAY = "21000000-0000-4000-8000-000000000002";
const ACC_BANK = "22000000-0000-4000-8000-000000000001";
const ACC_FEE_INC = "22000000-0000-4000-8000-000000000002";
const ACC_EXP = "22000000-0000-4000-8000-000000000003";
const ACC_GST_IN = "22000000-0000-4000-8000-000000000004";
const ACC_TDS_PAY = "22000000-0000-4000-8000-000000000005";
const CC_NORTH = "23000000-0000-4000-8000-000000000001";
const TAX_GST18 = "24000000-0000-4000-8000-000000000001";
const TAX_TDS10 = "24000000-0000-4000-8000-000000000002";

let db: PGlite;

beforeAll(async () => {
  db = await createDb();
  await db.exec(`
    insert into auth.users (id) values ('${U_PRINCIPAL}'), ('${U_ACCOUNTANT}'), ('${U_PARENT}'), ('${U_B_ADMIN}');

    insert into public.tenants (id, slug, board, name) values
      ('${T_A}', 'm12-school-a', 'CBSE', 'M12 School A'),
      ('${T_B}', 'm12-school-b', 'ICSE', 'M12 School B');

    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
      ('${T_A}', '${U_PRINCIPAL}', 'principal', 'active'),
      ('${T_A}', '${U_ACCOUNTANT}', 'accountant', 'active'),
      ('${T_A}', '${U_PARENT}', 'parent', 'active'),
      ('${T_B}', '${U_B_ADMIN}', 'principal', 'active');

    insert into public.financial_years (id, tenant_id, name, starts_on, ends_on, status) values
      ('${FY_A}', '${T_A}', 'FY 2026-27', '2026-04-01', '2027-03-31', 'open');

    insert into public.accounting_periods (id, tenant_id, financial_year_id, period_name, starts_on, ends_on, status) values
      ('${PERIOD_APR}', '${T_A}', '${FY_A}', 'Apr 2026', '2026-04-01', '2026-04-30', 'open'),
      ('${PERIOD_MAY}', '${T_A}', '${FY_A}', 'May 2026', '2026-05-01', '2026-05-31', 'locked');

    insert into public.chart_of_accounts (id, tenant_id, account_code, name, account_type, sub_type, normal_balance) values
      ('${ACC_BANK}', '${T_A}', '1010', 'Main Bank', 'asset', 'bank', 'debit'),
      ('${ACC_FEE_INC}', '${T_A}', '4010', 'Tuition Income', 'income', 'fee_income', 'credit'),
      ('${ACC_EXP}', '${T_A}', '5010', 'Facility Expense', 'expense', 'operating_expense', 'debit'),
      ('${ACC_GST_IN}', '${T_A}', '1150', 'GST Input Credit', 'asset', 'statutory', 'debit'),
      ('${ACC_TDS_PAY}', '${T_A}', '2150', 'TDS Payable', 'liability', 'statutory', 'credit');

    insert into public.cost_centres (id, tenant_id, code, name, campus_code, created_by) values
      ('${CC_NORTH}', '${T_A}', 'CC-NORTH', 'North Campus', 'NORTH', '${U_ACCOUNTANT}');

    insert into public.tax_codes (id, tenant_id, code, name, tax_type, rate_bps, ledger_account_id, created_by) values
      ('${TAX_GST18}', '${T_A}', 'GST18', 'GST 18%', 'gst', 1800, '${ACC_GST_IN}', '${U_ACCOUNTANT}'),
      ('${TAX_TDS10}', '${T_A}', 'TDS10', 'TDS 10%', 'tds', 1000, '${ACC_TDS_PAY}', '${U_ACCOUNTANT}');
  `);
});

afterAll(async () => {
  if (db) await db.close();
});

describe("Module 12 DB — vouchers, GST/TDS, period reopen, recurring, M11 bridge, consolidation & RLS", () => {
  it("denies anon and authenticated direct RPC execution", async () => {
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select * from public.finance_vouchers`)))).toBe("42501");
    expect(
      await denied(
        as(db, { role: "anon" }, () =>
          db.query(`select public.fin_campus_consolidation($1, $2, '2026-04-30')`, [T_A, FY_A]),
        ),
      ),
    ).toBe("42501");
    expect(
      await denied(
        as(db, { role: "authenticated", userId: U_ACCOUNTANT }, () =>
          db.query(`select public.fin_voucher_decide_and_post($1, $2, $3, 'approved', 'try')`, [T_A, FY_A, U_PRINCIPAL]),
        ),
      ),
    ).toBe("42501");
  });

  it("posts maker-checker expense voucher with GST + TDS into balanced immutable journal", async () => {
    const v = await db.query<{ id: string }>(
      `insert into public.finance_vouchers (
        tenant_id, voucher_no, voucher_type, voucher_date, campus_code, cost_centre_id,
        debit_account_id, credit_account_id, base_amount_paise, tax_code_id, tax_amount_paise,
        tds_code_id, tds_amount_paise, narration, idempotency_key, created_by
      ) values (
        $1, 'VCH-2604-0001', 'expense', '2026-04-15', 'NORTH', $2,
        $3, $4, 100000, $5, 18000, $6, 10000, 'April maintenance contract', 'vch-idem-1', $7
      ) returning id`,
      [T_A, CC_NORTH, ACC_EXP, ACC_BANK, TAX_GST18, TAX_TDS10, U_ACCOUNTANT],
    );
    const vId = v.rows[0]!.id;

    // Accountant cannot approve vouchers (42501 RBAC check fires before maker-checker)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.fin_voucher_decide_and_post($1, $2, $3, 'approved', 'self')`, [T_A, vId, U_ACCOUNTANT]),
        ),
      ),
    ).toBe("42501");

    // Independent principal approves & posts atomically
    const posted = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; journal_entry_id: string } }>(
        `select public.fin_voucher_decide_and_post($1, $2, $3, 'approved', 'Verified bill') as res`,
        [T_A, vId, U_PRINCIPAL],
      ),
    );
    expect(posted.rows[0]?.res.status).toBe("posted");
    const jId = posted.rows[0]!.res.journal_entry_id;

    // Verify journal lines balance: Dr 100k + Dr 18k = Cr 10k + Cr 108k = 118k
    const sums = await db.query<{ deb: string; cred: string }>(
      `select sum(debit_paise)::bigint deb, sum(credit_paise)::bigint cred from public.journal_entry_lines where journal_entry_id = $1`,
      [jId],
    );
    expect(Number(sums.rows[0]!.deb)).toBe(118_000);
    expect(Number(sums.rows[0]!.cred)).toBe(118_000);

    // Posted voucher immutability (55000)
    expect(await denied(db.query(`update public.finance_vouchers set narration = 'tampered' where id = $1`, [vId]))).toBe("55000");
    expect(await denied(db.query(`delete from public.finance_vouchers where id = $1`, [vId]))).toBe("55000");
  });

  it("bridges Module 11 fee events idempotently and supports consolidation & cash-flow reports", async () => {
    const lines = [
      { account_id: ACC_BANK, debit_paise: 50_000, credit_paise: 0 },
      { account_id: ACC_FEE_INC, debit_paise: 0, credit_paise: 50_000 },
    ];
    const p1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { journal_entry_id: string; replayed: boolean } }>(
        `select public.fin_post_module_event($1, 'm11_fees', 'pay-evt-001', 'fee.payment.received', '2026-04-16', 'M11 fee collection', $2::jsonb, 50000, 'NORTH', $3) as res`,
        [T_A, JSON.stringify(lines), U_ACCOUNTANT],
      ),
    );
    expect(p1.rows[0]?.res.replayed).toBe(false);

    // Duplicate delivery replays idempotently without second posting
    const p2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { journal_entry_id: string; replayed: boolean } }>(
        `select public.fin_post_module_event($1, 'm11_fees', 'pay-evt-001', 'fee.payment.received', '2026-04-16', 'M11 fee collection', $2::jsonb, 50000, 'NORTH', $3) as res`,
        [T_A, JSON.stringify(lines), U_ACCOUNTANT],
      ),
    );
    expect(p2.rows[0]?.res).toMatchObject({ journal_entry_id: p1.rows[0]!.res.journal_entry_id, replayed: true });

    // Campus consolidation shows NORTH campus data
    const cons = await as(db, { role: "service_role" }, () =>
      db.query<{ res: Array<{ campus_code: string; account_type: string }> }>(
        `select public.fin_campus_consolidation($1, $2, '2026-04-30') as res`,
        [T_A, FY_A],
      ),
    );
    expect(cons.rows[0]!.res.some((r) => r.campus_code === "NORTH" && r.account_type === "income")).toBe(true);

    // Cash flow statement: inflow 50k (fee) - outflow 108k (voucher net) = -58k
    const cf = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { inflows_paise: number; outflows_paise: number; net_cash_change_paise: number } }>(
        `select public.fin_cash_flow_statement($1, $2, '2026-04-30') as res`,
        [T_A, FY_A],
      ),
    );
    expect(cf.rows[0]?.res).toMatchObject({ inflows_paise: 50_000, outflows_paise: 108_000, net_cash_change_paise: -58_000 });
  });

  it("supports controlled maker-checker period reopening and idempotent recurring journals", async () => {
    const req = await db.query<{ id: string }>(
      `insert into public.period_reopen_requests (tenant_id, period_id, reason, requested_by)
       values ($1, $2, 'Late vendor invoice reconciliation needed', $3) returning id`,
      [T_A, PERIOD_MAY, U_ACCOUNTANT],
    );
    const reqId = req.rows[0]!.id;

    // Accountant cannot approve period reopening (42501 RBAC check)
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.fin_period_reopen_decide($1, $2, $3, 'approved', 'self')`, [T_A, reqId, U_ACCOUNTANT]),
        ),
      ),
    ).toBe("42501");

    // Principal cannot approve their OWN period reopen request (P0403 maker-checker)
    const selfReq = await db.query<{ id: string }>(
      `insert into public.period_reopen_requests (tenant_id, period_id, reason, requested_by)
       values ($1, $2, 'Principal self-open attempt test', $3) returning id`,
      [T_A, PERIOD_MAY, U_PRINCIPAL],
    );
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.fin_period_reopen_decide($1, $2, $3, 'approved', 'self')`, [T_A, selfReq.rows[0]!.id, U_PRINCIPAL]),
        ),
      ),
    ).toBe("P0403");

    // Principal approves reopening -> May 2026 becomes 'open'
    await as(db, { role: "service_role" }, () =>
      db.query(`select public.fin_period_reopen_decide($1, $2, $3, 'approved', 'Approved audit adjustment')`, [T_A, reqId, U_PRINCIPAL]),
    );
    const st = await db.query<{ status: string }>(`select status from public.accounting_periods where id = $1`, [PERIOD_MAY]);
    expect(st.rows[0]!.status).toBe("open");

    // Recurring journal posts once and advances next_run_date
    const recLines = [
      { account_id: ACC_EXP, debit_paise: 25_000, credit_paise: 0 },
      { account_id: ACC_BANK, debit_paise: 0, credit_paise: 25_000 },
    ];
    await db.query(
      `insert into public.recurring_journal_templates (tenant_id, name, frequency, next_run_date, campus_code, narration, lines_json, created_by)
       values ($1, 'Monthly Rent', 'monthly', '2026-04-25', 'NORTH', 'Campus rent', $2::jsonb, $3)`,
      [T_A, JSON.stringify(recLines), U_ACCOUNTANT],
    );
    const run1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { posted_count: number } }>(`select public.fin_run_recurring_journals($1, '2026-04-30', $2) as res`, [T_A, U_ACCOUNTANT]),
    );
    expect(run1.rows[0]?.res.posted_count).toBe(1);
    const run2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { posted_count: number } }>(`select public.fin_run_recurring_journals($1, '2026-04-30', $2) as res`, [T_A, U_ACCOUNTANT]),
    );
    expect(run2.rows[0]?.res.posted_count).toBe(0);
  });

  it("enforces RLS and cross-tenant isolation on all new finance tables", async () => {
    const countAs = (userId: string, sql: string) =>
      as(db, { role: "authenticated", userId }, async () => (await db.query<{ n: number }>(sql)).rows[0]!.n);

    expect(await countAs(U_ACCOUNTANT, `select count(*)::int n from public.finance_vouchers`)).toBe(1);
    expect(await countAs(U_PARENT, `select count(*)::int n from public.finance_vouchers`)).toBe(0);
    expect(await countAs(U_B_ADMIN, `select count(*)::int n from public.finance_vouchers`)).toBe(0);
    expect(await countAs(U_PARENT, `select count(*)::int n from public.finance_event_postings`)).toBe(0);
    expect(await countAs(U_B_ADMIN, `select count(*)::int n from public.cost_centres`)).toBe(0);

    // Cross-tenant FK rejected (23503)
    expect(
      await denied(
        db.query(
          `insert into public.tax_codes (tenant_id, code, name, tax_type, rate_bps, ledger_account_id)
           values ($1, 'BAD', 'Bad', 'gst', 1800, $2)`,
          [T_B, ACC_GST_IN],
        ),
      ),
    ).toBe("23503");
  });
});
