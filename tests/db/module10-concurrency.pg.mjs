/**
 * Multi-connection PostgreSQL concurrency test harness for Module 10 — Results & Report Cards.
 *
 * Requires a DISPOSABLE LOCAL PostgreSQL database via DATABASE_URL (refuses non-local hosts).
 * Example (when local PostgreSQL is available):
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/dronaiq_m10_test node tests/db/module10-concurrency.pg.mjs
 *
 * Verifies under genuinely parallel connections:
 *  1. Simultaneous `publish_result_batch` calls serialize cleanly (1 fresh, 1 replayed).
 *  2. Simultaneous `transition_result_batch_status` calls with the same `p_expected_version`
 *     allow strictly one winner; the loser receives `P0409`.
 *  3. Simultaneous `decide_result_moderation_proposal` calls allow strictly one decision;
 *     the loser receives `P0409`.
 */

const rawUrl = process.env.DATABASE_URL;
if (!rawUrl) {
  console.log("SKIP: DATABASE_URL not set; multi-connection Module 10 PostgreSQL concurrency test not executed.");
  process.exit(0);
}

const parsed = new URL(rawUrl);
const allowedHosts = new Set(["127.0.0.1", "localhost", "::1"]);
if (!allowedHosts.has(parsed.hostname)) {
  console.error(`REFUSED: DATABASE_URL host "${parsed.hostname}" is not a local disposable database.`);
  process.exit(2);
}

const { default: pg } = await import("pg").catch(() => {
  console.log("SKIP: `pg` package not installed in this workspace; install in a disposable environment to run this harness.");
  process.exit(0);
});

const pool = new pg.Pool({ connectionString: rawUrl, max: 6 });

try {
  const { rows } = await pool.query(
    `select id, tenant_id, optimistic_version from public.result_batches where status = 'approved' limit 1`,
  );
  if (rows.length === 0) {
    console.log("SKIP: No approved result_batch fixture found in local database.");
    process.exit(0);
  }
  const { id: batchId, tenant_id: tenantId, optimistic_version: ver } = rows[0];
  const actorId = "00000000-0000-4000-8000-000000000099";

  // 1. Concurrent publish_result_batch
  const [a, b] = await Promise.all([
    pool.query(
      `select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, $4) as res`,
      [tenantId, batchId, actorId, ver],
    ),
    pool.query(
      `select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb, $4) as res`,
      [tenantId, batchId, actorId, ver],
    ),
  ]);
  const outcomes = [a.rows[0].res.replayed, b.rows[0].res.replayed].sort();
  if (outcomes[0] !== false || outcomes[1] !== true) {
    throw new Error(`Expected exactly one fresh publish and one replay, got: ${JSON.stringify(outcomes)}`);
  }
  console.log("PASS: Concurrent publish_result_batch serialized cleanly (1 fresh, 1 replayed).");

  // 2. Concurrent transition_result_batch_status on an in_review fixture (if present)
  const rev = await pool.query(
    `select id, tenant_id, optimistic_version from public.result_batches where status = 'in_review' limit 1`,
  );
  if (rev.rows.length > 0) {
    const r = rev.rows[0];
    const settled = await Promise.allSettled([
      pool.query(
        `select public.transition_result_batch_status($1, $2, 'moderation_requested', $3, 'teacher', $4, 'race1', '{}'::jsonb)`,
        [r.tenant_id, r.id, actorId, r.optimistic_version],
      ),
      pool.query(
        `select public.transition_result_batch_status($1, $2, 'moderation_requested', $3, 'teacher', $4, 'race2', '{}'::jsonb)`,
        [r.tenant_id, r.id, actorId, r.optimistic_version],
      ),
    ]);
    const okCount = settled.filter((s) => s.status === "fulfilled").length;
    const conflictCount = settled.filter((s) => s.status === "rejected" && s.reason?.code === "P0409").length;
    if (okCount !== 1 || conflictCount !== 1) {
      throw new Error(`Expected 1 winner and 1 P0409 conflict, got ok=${okCount}, conflict=${conflictCount}`);
    }
    console.log("PASS: Concurrent transition_result_batch_status rejected stale race with P0409.");
  }

  // 3. Concurrent decide_result_moderation_proposal on a pending fixture (if present)
  const prop = await pool.query(
    `select id, tenant_id from public.result_moderation_proposals where status = 'pending' limit 1`,
  );
  if (prop.rows.length > 0) {
    const p = prop.rows[0];
    const settled = await Promise.allSettled([
      pool.query(
        `select public.decide_result_moderation_proposal($1, $2, $3, 'principal', 'approved', 'raceA')`,
        [p.tenant_id, p.id, actorId],
      ),
      pool.query(
        `select public.decide_result_moderation_proposal($1, $2, $3, 'principal', 'rejected', 'raceB')`,
        [p.tenant_id, p.id, actorId],
      ),
    ]);
    const okCount = settled.filter((s) => s.status === "fulfilled").length;
    const conflictCount = settled.filter((s) => s.status === "rejected" && s.reason?.code === "P0409").length;
    if (okCount !== 1 || conflictCount !== 1) {
      throw new Error(`Expected 1 moderation winner and 1 P0409 conflict, got ok=${okCount}, conflict=${conflictCount}`);
    }
    console.log("PASS: Concurrent decide_result_moderation_proposal allowed strictly one decision.");
  }
} finally {
  await pool.end();
}
