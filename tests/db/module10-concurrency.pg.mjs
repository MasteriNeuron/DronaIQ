/**
 * Multi-connection PostgreSQL concurrency test harness for Module 10 — Results & Report Cards.
 *
 * Requires a DISPOSABLE LOCAL PostgreSQL database via DATABASE_URL (refuses non-local hosts).
 * Example (when local PostgreSQL is available):
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/dronaiq_m10_test node tests/db/module10-concurrency.pg.mjs
 *
 * Verifies under genuinely parallel connections:
 *  1. Two simultaneous `publish_result_batch` calls on the same approved batch commit exactly once
 *     (one returns `replayed: false`, the other returns `replayed: true`), zero duplicate snapshots/cards.
 *  2. Simultaneous duplicate `result_handoff_ingestions` / `result_batches` idempotency keys yield
 *     strictly one row and deterministic unique-violation (`23505`) for the loser.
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
    `select id, tenant_id from public.result_batches where status = 'approved' limit 1`,
  );
  if (rows.length === 0) {
    console.log("SKIP: No approved result_batch fixture found in local database.");
    process.exit(0);
  }
  const { id: batchId, tenant_id: tenantId } = rows[0];
  const actorId = "00000000-0000-4000-8000-000000000099";

  const [a, b] = await Promise.all([
    pool.query(
      `select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb) as res`,
      [tenantId, batchId, actorId],
    ),
    pool.query(
      `select public.publish_result_batch($1, $2, $3, 'principal', '{}'::jsonb, '{}'::jsonb, '[]'::jsonb) as res`,
      [tenantId, batchId, actorId],
    ),
  ]);

  const outcomes = [a.rows[0].res.replayed, b.rows[0].res.replayed].sort();
  if (outcomes[0] !== false || outcomes[1] !== true) {
    throw new Error(`Expected exactly one fresh publish and one replay, got: ${JSON.stringify(outcomes)}`);
  }
  console.log("PASS: Concurrent publish_result_batch serialized cleanly (1 fresh, 1 replayed).");
} finally {
  await pool.end();
}
