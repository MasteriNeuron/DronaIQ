/**
 * Multi-connection PostgreSQL concurrency test harness for Module 12 — Finance & Accounting.
 * Requires a DISPOSABLE LOCAL PostgreSQL database via DATABASE_URL (refuses non-local hosts).
 */
const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  console.log("SKIP: DATABASE_URL not set; multi-connection Module 12 PostgreSQL concurrency test not executed.");
  process.exit(0);
}
const parsed = new URL(rawUrl);
if (!new Set(["127.0.0.1", "localhost", "::1"]).has(parsed.hostname)) {
  console.error(`REFUSED: DATABASE_URL host "${parsed.hostname}" is not a local disposable database.`);
  process.exit(2);
}
const { default: pg } = await import("pg").catch(() => {
  console.log("SKIP: `pg` package not installed in this workspace.");
  process.exit(0);
});
const pool = new pg.Pool({ connectionString: rawUrl, max: 6 });
try {
  const v = await pool.query(`select tenant_id, id from public.finance_vouchers where status = 'pending_approval' limit 1`);
  if (v.rows.length === 0) {
    console.log("SKIP: No pending voucher fixture found.");
    process.exit(0);
  }
  const actorId = "00000000-0000-4000-8000-000000000099";
  const settled = await Promise.allSettled([
    pool.query(`select public.fin_voucher_decide_and_post($1, $2, $3, 'approved', 'race1')`, [v.rows[0].tenant_id, v.rows[0].id, actorId]),
    pool.query(`select public.fin_voucher_decide_and_post($1, $2, $3, 'rejected', 'race2')`, [v.rows[0].tenant_id, v.rows[0].id, actorId]),
  ]);
  const ok = settled.filter((s) => s.status === "fulfilled").length;
  const conflict = settled.filter((s) => s.status === "rejected" && s.reason?.code === "P0409").length;
  if (ok !== 1 || conflict !== 1) throw new Error(`Expected 1 winner and 1 P0409 conflict, got ok=${ok}, conflict=${conflict}`);
  console.log("PASS: Concurrent fin_voucher_decide_and_post allowed strictly one decision.");
} finally {
  await pool.end();
}
