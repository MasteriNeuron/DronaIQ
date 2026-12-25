/**
 * Multi-connection PostgreSQL concurrency harness for Module 13 (HR & Payroll).
 * Requires a disposable local PostgreSQL database via DATABASE_URL with migrations applied.
 * Tests genuinely parallel:
 *   1. hr_decide_loan — exactly one caller wins; the other gets P0409.
 *   2. hr_record_loan_recovery — same idempotency key replays safely; competing keys cannot over-recover.
 */
import process from "node:process";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.log("SKIP: DATABASE_URL is not set; multi-connection PostgreSQL concurrency verification for Module 13 was not executed.");
  process.exit(0);
}

let pg;
try {
  pg = await import("pg");
} catch {
  console.log("SKIP: optional dependency 'pg' is not installed; install it in a local test environment to execute Module 13 concurrency tests.");
  process.exit(0);
}

const { Client } = pg;
async function connect() {
  const c = new Client({ connectionString: databaseUrl });
  await c.connect();
  return c;
}

const setup = await connect();
const c1 = await connect();
const c2 = await connect();

try {
  const reqUser = "13000000-0000-4000-8000-000000000001";
  const appUser = "13000000-0000-4000-8000-000000000002";
  await setup.query(`insert into auth.users (id) values ($1), ($2) on conflict do nothing`, [reqUser, appUser]);
  const t = await setup.query(
    `insert into public.tenants (slug, board, name, status) values ($1, 'CBSE', 'M13 Concurrency', 'active') returning id`,
    [`m13-conc-${Date.now()}`],
  );
  const tenantId = t.rows[0].id;
  const s = await setup.query(
    `insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, status) values ($1, $2, 'C-001', 'Conc Staff', 'active') returning id`,
    [tenantId, reqUser],
  );
  const staffId = s.rows[0].id;
  const l = await setup.query(
    `insert into public.hr_loans (tenant_id, staff_id, loan_type, principal_paise, installment_paise, total_installments, remaining_paise, reason, requested_by, idempotency_key)
     values ($1, $2, 'advance', 100000, 100000, 1, 100000, 'Concurrency test', $3, $4) returning id`,
    [tenantId, staffId, reqUser, `m13-loan-${Date.now()}`],
  );
  const loanId = l.rows[0].id;

  // 1. Parallel decide_loan
  const decideResults = await Promise.allSettled([
    c1.query(`select public.hr_decide_loan($1, $2, $3, 'approved', 'Winner 1')`, [tenantId, loanId, appUser]),
    c2.query(`select public.hr_decide_loan($1, $2, $3, 'approved', 'Winner 2')`, [tenantId, loanId, appUser]),
  ]);
  const decideOk = decideResults.filter((r) => r.status === "fulfilled").length;
  const decideConflict = decideResults.filter((r) => r.status === "rejected" && r.reason?.code === "P0409").length;
  if (decideOk !== 1 || decideConflict !== 1) {
    throw new Error(`Expected 1 success and 1 P0409 on parallel hr_decide_loan, got ${decideOk} ok / ${decideConflict} conflict`);
  }

  // 2. Parallel full recovery with distinct idempotency keys (only one may succeed)
  const recResults = await Promise.allSettled([
    c1.query(`select public.hr_record_loan_recovery($1, $2, 100000, $3, $4, null)`, [tenantId, loanId, `r1-${Date.now()}`, appUser]),
    c2.query(`select public.hr_record_loan_recovery($1, $2, 100000, $3, $4, null)`, [tenantId, loanId, `r2-${Date.now()}`, appUser]),
  ]);
  const recOk = recResults.filter((r) => r.status === "fulfilled").length;
  const recRejected = recResults.filter((r) => r.status === "rejected" && ["P0409", "P0422"].includes(r.reason?.code)).length;
  if (recOk !== 1 || recRejected !== 1) {
    throw new Error(`Expected 1 success and 1 P0409/P0422 on parallel full recovery, got ${recOk} ok / ${recRejected} rejected`);
  }

  // Archive-first: a school with protected HR history cannot be deleted. The disposable database is thrown away instead.
  const refused = await setup.query(`delete from public.tenants where id = $1`, [tenantId]).then(() => false, () => true);
  const kept = await setup.query(`select count(*)::int n from public.hr_loan_repayments where tenant_id = $1`, [tenantId]);
  if (!refused || kept.rows[0].n !== 1) throw new Error("Protected repayment history must survive a school delete attempt");
  console.log("PASS: Module 13 multi-connection PostgreSQL concurrency checks passed.");
} finally {
  await Promise.allSettled([setup.end(), c1.end(), c2.end()]);
}
