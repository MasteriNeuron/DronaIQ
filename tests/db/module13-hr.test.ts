import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";

const U = {
  principal: "10000000-0000-4000-8000-000000000001",
  admin: "10000000-0000-4000-8000-000000000002",
  accountant: "10000000-0000-4000-8000-000000000003",
  teacherA: "10000000-0000-4000-8000-000000000004",
  teacherB: "10000000-0000-4000-8000-000000000005",
  parent: "10000000-0000-4000-8000-000000000006",
  tenantBPrincipal: "10000000-0000-4000-8000-000000000007",
};

let db: PGlite;
let tenantA = "";
let tenantB = "";
let sessionA = "";
let staffA = "";
let staffB = "";
let staffOtherTenant = "";

beforeAll(async () => {
  db = await createDb();
  for (const id of Object.values(U)) {
    await db.query(`insert into auth.users (id) values ($1)`, [id]);
  }
  const ta = await db.query<{ id: string }>(`insert into public.tenants (slug, board, name, status) values ('m13-school-a', 'CBSE', 'M13 School A', 'active') returning id`);
  const tb = await db.query<{ id: string }>(`insert into public.tenants (slug, board, name, status) values ('m13-school-b', 'CBSE', 'M13 School B', 'active') returning id`);
  tenantA = ta.rows[0]!.id;
  tenantB = tb.rows[0]!.id;

  const memberships: Array<[string, string, string]> = [
    [tenantA, U.principal, "principal"],
    [tenantA, U.admin, "admin_staff"],
    [tenantA, U.accountant, "accountant"],
    [tenantA, U.teacherA, "teacher"],
    [tenantA, U.teacherB, "teacher"],
    [tenantA, U.parent, "parent"],
    [tenantB, U.tenantBPrincipal, "principal"],
  ];
  for (const [tid, uid, role] of memberships) {
    await db.query(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ($1, $2, $3, 'active')`, [tid, uid, role]);
  }

  const sess = await db.query<{ id: string }>(
    `insert into public.academic_sessions (tenant_id, name, starts_on, ends_on, is_active, status) values ($1, '2026-27', '2026-04-01', '2027-03-31', true, 'active') returning id`,
    [tenantA],
  );
  sessionA = sess.rows[0]!.id;

  const s1 = await db.query<{ id: string }>(
    `insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, status) values ($1, $2, 'EMP-001', 'Teacher A', 'active') returning id`,
    [tenantA, U.teacherA],
  );
  const s2 = await db.query<{ id: string }>(
    `insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, status) values ($1, $2, 'EMP-002', 'Teacher B', 'active') returning id`,
    [tenantA, U.teacherB],
  );
  const s3 = await db.query<{ id: string }>(
    `insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, status) values ($1, $2, 'EMP-B01', 'Tenant B Staff', 'active') returning id`,
    [tenantB, U.tenantBPrincipal],
  );
  staffA = s1.rows[0]!.id;
  staffB = s2.rows[0]!.id;
  staffOtherTenant = s3.rows[0]!.id;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe("Module 13 HR & Payroll database & RLS", () => {
  it("enforces immutability of locked statutory policies and append-only lifecycle events", async () => {
    const p = await db.query<{ id: string }>(
      `insert into public.hr_statutory_policies (tenant_id, policy_code, version_number, effective_from, is_locked, created_by)
       values ($1, 'india_epf', 1, '2026-04-01', true, $2) returning id`,
      [tenantA, U.principal],
    );
    expect(await denied(db.query(`update public.hr_statutory_policies set epf_employee_bps = 1000 where id = $1`, [p.rows[0]!.id]))).toBe("55000");
    expect(await denied(db.query(`delete from public.hr_statutory_policies where id = $1`, [p.rows[0]!.id]))).toBe("55000");

    const ev = await db.query<{ id: string }>(
      `insert into public.hr_employment_events (tenant_id, staff_id, event_type, effective_date, recorded_by)
       values ($1, $2, 'joining', '2024-06-01', $3) returning id`,
      [tenantA, staffA, U.admin],
    );
    expect(await denied(db.query(`update public.hr_employment_events set event_type = 'promotion' where id = $1`, [ev.rows[0]!.id]))).toBe("55000");
    expect(await denied(db.query(`delete from public.hr_employment_events where id = $1`, [ev.rows[0]!.id]))).toBe("55000");
  });

  it("enforces loan maker-checker, idempotent recovery to settled, and append-only repayments", async () => {
    const loan = await db.query<{ id: string }>(
      `insert into public.hr_loans (tenant_id, staff_id, loan_type, principal_paise, installment_paise, total_installments, remaining_paise, reason, requested_by, idempotency_key)
       values ($1, $2, 'advance', 100000, 50000, 2, 100000, 'Medical advance', $3, 'loan-idem-1') returning id`,
      [tenantA, staffA, U.teacherA],
    );
    const loanId = loan.rows[0]!.id;

    // DB constraint rejects self-approval directly
    expect(await denied(db.query(`update public.hr_loans set approved_by = $2 where id = $1`, [loanId, U.teacherA]))).toBe("23514");
    // RPC rejects self-approval with P0403
    expect(await denied(db.query(`select public.hr_decide_loan($1, $2, $3, 'approved', 'self')`, [tenantA, loanId, U.teacherA]))).toBe("P0403");
    // Anon cannot execute RPC
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select public.hr_decide_loan($1, $2, $3, 'approved', 'anon')`, [tenantA, loanId, U.principal])))).toBe("42501");

    const decided = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string } }>(`select public.hr_decide_loan($1, $2, $3, 'approved', 'Approved by principal') as res`, [tenantA, loanId, U.principal]),
    );
    expect(decided.rows[0]!.res.status).toBe("active");

    // Duplicate recovery key replays without double-debiting
    const r1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { remaining_paise: number; replayed: boolean } }>(
        `select public.hr_record_loan_recovery($1, $2, 60000, 'rec-key-1', $3, null) as res`,
        [tenantA, loanId, U.accountant],
      ),
    );
    expect(r1.rows[0]!.res).toMatchObject({ remaining_paise: 40000, replayed: false });

    const r1Dup = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { replayed: boolean } }>(
        `select public.hr_record_loan_recovery($1, $2, 60000, 'rec-key-1', $3, null) as res`,
        [tenantA, loanId, U.accountant],
      ),
    );
    expect(r1Dup.rows[0]!.res.replayed).toBe(true);

    // Over-recovery rejected
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.hr_record_loan_recovery($1, $2, 50000, 'rec-key-over', $3, null)`, [tenantA, loanId, U.accountant]),
        ),
      ),
    ).toBe("P0422");

    // Final installment settles loan
    const r2 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { remaining_paise: number; status: string } }>(
        `select public.hr_record_loan_recovery($1, $2, 40000, 'rec-key-2', $3, null) as res`,
        [tenantA, loanId, U.accountant],
      ),
    );
    expect(r2.rows[0]!.res).toMatchObject({ remaining_paise: 0, status: "settled" });

    // Repayment ledger is append-only
    expect(await denied(db.query(`delete from public.hr_loan_repayments where loan_id = $1`, [loanId]))).toBe("55000");
  });

  it("enforces reimbursement maker-checker and emits hr.reimbursement.approved", async () => {
    const c = await db.query<{ id: string }>(
      `insert into public.hr_reimbursements (tenant_id, staff_id, category, amount_paise, description, requested_by, idempotency_key)
       values ($1, $2, 'books', 150000, 'Reference textbooks', $3, 'claim-idem-1') returning id`,
      [tenantA, staffA, U.teacherA],
    );
    const claimId = c.rows[0]!.id;
    expect(await denied(db.query(`select public.hr_decide_reimbursement($1, $2, $3, 'approved', 'self')`, [tenantA, claimId, U.teacherA]))).toBe("P0403");

    const ok = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string } }>(`select public.hr_decide_reimbursement($1, $2, $3, 'approved', 'Valid receipt') as res`, [tenantA, claimId, U.principal]),
    );
    expect(ok.rows[0]!.res.status).toBe("approved");

    const evt = await db.query<{ event_type: string }>(
      `select event_type from public.domain_events where tenant_id = $1 and event_type = 'hr.reimbursement.approved' and idempotency_key = $2`,
      [tenantA, `hr.reimbursement.approved:${claimId}`],
    );
    expect(evt.rows).toHaveLength(1);
  });

  it("handles leave encashment and prevents over-encashment", async () => {
    await db.query(
      `insert into public.staff_leave_balances (tenant_id, academic_session_id, staff_id, leave_type, allocated_days, carried_forward_days, used_days)
       values ($1, $2, $3, 'el', 10, 2, 3)`,
      [tenantA, sessionA, staffA],
    );
    // Remaining = 9
    expect(
      await denied(
        as(db, { role: "service_role" }, () =>
          db.query(`select public.hr_encash_leave($1, $2, $3, 'el', 10, $4)`, [tenantA, staffA, sessionA, U.principal]),
        ),
      ),
    ).toBe("P0409");

    const ok = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { encashed_days: number; remaining_days: number } }>(
        `select public.hr_encash_leave($1, $2, $3, 'el', 4, $4) as res`,
        [tenantA, staffA, sessionA, U.principal],
      ),
    );
    expect(ok.rows[0]!.res).toMatchObject({ encashed_days: 4, remaining_days: 5 });
  });

  it("finalizes FnF atomically (maker-checker, exits staff, appends event, immutable, emits outbox)", async () => {
    const fnf = await db.query<{ id: string; net_payable_paise: string }>(
      `insert into public.hr_fnf_settlements (
         tenant_id, staff_id, separation_date, unpaid_salary_paise, leave_encashment_paise,
         gratuity_paise, bonus_arrears_paise, loan_recovery_paise, notice_recovery_paise, prepared_by
       ) values ($1, $2, '2026-12-31', 5000000, 1000000, 15000000, 500000, 2000000, 500000, $3)
       returning id, net_payable_paise`,
      [tenantA, staffB, U.accountant],
    );
    const fnfId = fnf.rows[0]!.id;
    expect(Number(fnf.rows[0]!.net_payable_paise)).toBe(19_000_000);

    // Self-approval denied
    expect(await denied(db.query(`select public.hr_finalize_fnf_settlement($1, $2, $3)`, [tenantA, fnfId, U.accountant]))).toBe("P0403");

    const res = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; replayed: boolean; net_payable_paise: number } }>(
        `select public.hr_finalize_fnf_settlement($1, $2, $3) as res`,
        [tenantA, fnfId, U.principal],
      ),
    );
    expect(res.rows[0]!.res).toMatchObject({ status: "finalized", replayed: false, net_payable_paise: 19_000_000 });

    // Idempotent replay
    const replay = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { status: string; replayed: boolean } }>(`select public.hr_finalize_fnf_settlement($1, $2, $3) as res`, [tenantA, fnfId, U.principal]),
    );
    expect(replay.rows[0]!.res).toMatchObject({ status: "finalized", replayed: true });

    // Staff marked exited + separation event recorded + domain event emitted
    const sp = await db.query<{ status: string }>(`select status from public.staff_profiles where id = $1`, [staffB]);
    expect(sp.rows[0]!.status).toBe("exited");
    const sep = await db.query(`select 1 from public.hr_employment_events where tenant_id = $1 and staff_id = $2 and event_type = 'separation'`, [tenantA, staffB]);
    expect(sep.rows).toHaveLength(1);
    const evt = await db.query(`select 1 from public.domain_events where tenant_id = $1 and event_type = 'hr.fnf.finalized' and idempotency_key = $2`, [tenantA, `hr.fnf.finalized:${fnfId}`]);
    expect(evt.rows).toHaveLength(1);

    // Finalized FnF is immutable
    expect(await denied(db.query(`update public.hr_fnf_settlements set notes = 'tamper' where id = $1`, [fnfId]))).toBe("55000");
    expect(await denied(db.query(`delete from public.hr_fnf_settlements where id = $1`, [fnfId]))).toBe("55000");
  });

  it("emits idempotent payroll-accounting-handoff.v1 only for approved/locked payroll runs", async () => {
    const run = await db.query<{ id: string }>(
      `insert into public.payroll_runs (tenant_id, academic_session_id, pay_year, pay_month, status, total_gross_paise, total_deductions_paise, total_net_paise, prepared_by)
       values ($1, $2, 2026, 11, 'draft', 5000000, 600000, 4400000, $3) returning id`,
      [tenantA, sessionA, U.accountant],
    );
    const runId = run.rows[0]!.id;
    await db.query(
      `insert into public.payroll_slips (tenant_id, payroll_run_id, staff_id, working_days, paid_days, gross_paise, total_deductions_paise, net_pay_paise)
       values ($1, $2, $3, 30, 30, 5000000, 600000, 4400000)`,
      [tenantA, runId, staffA],
    );

    // Draft run rejected
    expect(await denied(db.query(`select public.hr_emit_payroll_accounting_handoff($1, $2)`, [tenantA, runId]))).toBe("P0409");

    await db.query(`update public.payroll_runs set status = 'approved', approved_by = $2 where id = $1`, [runId, U.principal]);

    const h1 = await as(db, { role: "service_role" }, () =>
      db.query<{ res: { contract: string; emitted: boolean; total_gross_paise: number; total_net_paise: number } }>(
        `select public.hr_emit_payroll_accounting_handoff($1, $2) as res`,
        [tenantA, runId],
      ),
    );
    expect(h1.rows[0]!.res).toMatchObject({
      contract: "payroll-accounting-handoff.v1",
      emitted: true,
      total_gross_paise: 5_000_000,
      total_net_paise: 4_400_000,
    });

    // Replay does not duplicate domain event
    await as(db, { role: "service_role" }, () =>
      db.query(`select public.hr_emit_payroll_accounting_handoff($1, $2)`, [tenantA, runId]),
    );
    const evts = await db.query<{ payload: { contract: string; total_gross_paise: number } }>(
      `select payload from public.domain_events where tenant_id = $1 and event_type = 'payroll.approved' and idempotency_key = $2`,
      [tenantA, `payroll.approved:${runId}`],
    );
    expect(evts.rows).toHaveLength(1);
    expect(evts.rows[0]!.payload.contract).toBe("payroll-accounting-handoff.v1");
  });

  it("enforces cross-tenant FK and strict FORCE RLS scoping across roles", async () => {
    // Cross-tenant FK rejected
    expect(
      await denied(
        db.query(
          `insert into public.hr_employee_records (tenant_id, staff_id) values ($1, $2)`,
          [tenantA, staffOtherTenant],
        ),
      ),
    ).toBe("23503");

    // Seed doc + record for teacherA
    await db.query(`insert into public.hr_employee_records (tenant_id, staff_id, pan_last4, bank_account_last4, bank_ifsc) values ($1, $2, '123F', '4321', 'HDFC0001234')`, [tenantA, staffA]);
    await db.query(`insert into public.hr_employee_documents (tenant_id, staff_id, doc_type, label, storage_key, uploaded_by) values ($1, $2, 'contract', 'Contract', 'tenants/a/hr/doc1.pdf', $3)`, [tenantA, staffA, U.admin]);

    // Teacher A sees own record, loan, reimbursement, doc
    const selfLoans = await as(db, { role: "authenticated", userId: U.teacherA }, () => db.query(`select id from public.hr_loans`));
    expect(selfLoans.rows).toHaveLength(1);
    const selfRec = await as(db, { role: "authenticated", userId: U.teacherA }, () => db.query(`select id from public.hr_employee_records`));
    expect(selfRec.rows).toHaveLength(1);

    // Teacher B sees zero of Teacher A's confidential rows
    const otherLoans = await as(db, { role: "authenticated", userId: U.teacherB }, () => db.query(`select id from public.hr_loans`));
    expect(otherLoans.rows).toHaveLength(0);
    const otherRec = await as(db, { role: "authenticated", userId: U.teacherB }, () => db.query(`select id from public.hr_employee_records`));
    expect(otherRec.rows).toHaveLength(0);
    const otherDocs = await as(db, { role: "authenticated", userId: U.teacherB }, () => db.query(`select id from public.hr_employee_documents`));
    expect(otherDocs.rows).toHaveLength(0);

    // Parent sees zero rows across HR tables
    const parentLoans = await as(db, { role: "authenticated", userId: U.parent }, () => db.query(`select id from public.hr_loans`));
    expect(parentLoans.rows).toHaveLength(0);
    const parentPolicies = await as(db, { role: "authenticated", userId: U.parent }, () => db.query(`select id from public.hr_statutory_policies`));
    expect(parentPolicies.rows).toHaveLength(0);

    // Tenant B principal sees zero Tenant A rows
    const tbLoans = await as(db, { role: "authenticated", userId: U.tenantBPrincipal }, () => db.query(`select id from public.hr_loans`));
    expect(tbLoans.rows).toHaveLength(0);
    const tbFnf = await as(db, { role: "authenticated", userId: U.tenantBPrincipal }, () => db.query(`select id from public.hr_fnf_settlements`));
    expect(tbFnf.rows).toHaveLength(0);

    // Tenant A principal and accountant see Tenant A rows
    const princLoans = await as(db, { role: "authenticated", userId: U.principal }, () => db.query(`select id from public.hr_loans`));
    expect(princLoans.rows).toHaveLength(1);
    const acctFnf = await as(db, { role: "authenticated", userId: U.accountant }, () => db.query(`select id from public.hr_fnf_settlements`));
    expect(acctFnf.rows).toHaveLength(1);
  });
});
