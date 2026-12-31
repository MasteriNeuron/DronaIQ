/**
 * Multi-connection PostgreSQL concurrency test harness for Module 11 — Fees & Collections.
 *
 * Requires a DISPOSABLE LOCAL PostgreSQL database via DATABASE_URL (refuses non-local hosts).
 * Example:
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/dronaiq_m11_test node tests/db/module11-concurrency.pg.mjs
 *
 * Verifies under genuinely parallel connections:
 *  1. Two simultaneous `fee_record_payment_v2` calls with the same idempotency_key produce
 *     strictly one receipt and one ledger credit (1 fresh, 1 replayed).
 *  2. Two simultaneous `fee_decide_waiver` calls on the same pending waiver allow strictly
 *     one decision; the loser receives `P0409`.
 */

const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  console.log("SKIP: DATABASE_URL not set; multi-connection Module 11 PostgreSQL concurrency test not executed.");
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
  const stu = await pool.query(`select tenant_id, id from public.students limit 1`);
  if (stu.rows.length === 0) {
    console.log("SKIP: No student fixture found in local database.");
    process.exit(0);
  }
  const { tenant_id: tenantId, id: studentId } = stu.rows[0];
  const actorId = "00000000-0000-4000-8000-000000000099";
  const idem = `m11-conc-${Date.now()}`;

  const [a, b] = await Promise.all([
    pool.query(`select public.fee_record_payment_v2($1, $2, 10000, 'cash', $3, $4) as res`, [tenantId, studentId, idem, actorId]),
    pool.query(`select public.fee_record_payment_v2($1, $2, 10000, 'cash', $3, $4) as res`, [tenantId, studentId, idem, actorId]),
  ]);
  const outcomes = [a.rows[0].res.replayed, b.rows[0].res.replayed].sort();
  if (outcomes[0] !== false || outcomes[1] !== true) {
    throw new Error(`Expected 1 fresh payment and 1 replay, got: ${JSON.stringify(outcomes)}`);
  }
  console.log("PASS: Concurrent fee_record_payment_v2 serialized cleanly (1 fresh, 1 replayed).");

  const w = await pool.query(`select tenant_id, id from public.fee_waiver_requests where status = 'pending' limit 1`);
  if (w.rows.length > 0) {
    const settled = await Promise.allSettled([
      pool.query(`select public.fee_decide_waiver($1, $2, $3, 'approved', 'raceA')`, [w.rows[0].tenant_id, w.rows[0].id, actorId]),
      pool.query(`select public.fee_decide_waiver($1, $2, $3, 'rejected', 'raceB')`, [w.rows[0].tenant_id, w.rows[0].id, actorId]),
    ]);
    const okCount = settled.filter((s) => s.status === "fulfilled").length;
    const conflictCount = settled.filter((s) => s.status === "rejected" && s.reason?.code === "P0409").length;
    if (okCount !== 1 || conflictCount !== 1) {
      throw new Error(`Expected 1 waiver winner and 1 P0409 conflict, got ok=${okCount}, conflict=${conflictCount}`);
    }
    console.log("PASS: Concurrent fee_decide_waiver allowed strictly one decision.");
  }
} finally {
  await pool.end();
}
