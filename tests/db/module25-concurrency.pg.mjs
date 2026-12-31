/**
 * Real multi-connection PostgreSQL concurrency test for Module 25 serial allocation
 * and duplicate-idempotency certificate requests.
 *
 * Requires a DISPOSABLE LOCAL PostgreSQL instance with all migrations (001..20261219025002) applied.
 * Refuses non-local DATABASE_URL hosts so it can never touch hosted/production databases.
 *
 * Usage:
 *   DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/dronaiq_m25_test node tests/db/module25-concurrency.pg.mjs
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.log("SKIP: DATABASE_URL not set (disposable local PostgreSQL required for multi-connection concurrency test).");
  process.exit(0);
}

const parsed = new URL(url);
if (!["127.0.0.1", "localhost", "::1"].includes(parsed.hostname)) {
  throw new Error(`Refusing non-local DATABASE_URL host: ${parsed.hostname}`);
}

const pool = new pg.Pool({ connectionString: url, max: 12 });
const tenantId = randomUUID();
const userId = randomUUID();
const concurrency = 12;

try {
  await pool.query(
    `insert into public.tenants (id, name, slug, board, status) values ($1, 'Concurrency School', $2, 'CBSE', 'active')`,
    [tenantId, `conc-${tenantId.slice(0, 8)}`],
  );

  // 1. Concurrent serial allocation across 12 independent PostgreSQL connections
  const serialResults = await Promise.all(
    Array.from({ length: concurrency }, () =>
      pool.query(
        `select * from public.allocate_certificate_serial_v2($1, 'tc', '2026-27', 'TC', 'main', null, null, $2)`,
        [tenantId, userId],
      ),
    ),
  );
  const serials = serialResults.map((r) => r.rows[0].serial_no);
  const seqs = serialResults.map((r) => r.rows[0].sequence_number).sort((a, b) => a - b);
  assert.equal(new Set(serials).size, concurrency, `Duplicate serials detected: ${serials.join(", ")}`);
  assert.deepEqual(
    seqs,
    Array.from({ length: concurrency }, (_, i) => i + 1),
    `Expected gap-free sequence 1..${concurrency}, got ${seqs.join(",")}`,
  );

  // 2. Concurrent duplicate-idempotency certificate request creation
  const idemKey = `conc-idem-${randomUUID()}`;
  const reqOutcomes = await Promise.allSettled(
    Array.from({ length: concurrency }, () =>
      pool.query(
        `insert into public.certificate_requests (
           tenant_id, idempotency_key, type_code, category, academic_year_label,
           subject_type, requested_by_user_id, requested_by_role
         ) values ($1, $2, 'bonafide', 'institutional', '2026-27', 'institutional', $3, 'admin_staff')
         returning id`,
        [tenantId, idemKey, userId],
      ),
    ),
  );
  const fulfilled = reqOutcomes.filter((o) => o.status === "fulfilled");
  const rejected = reqOutcomes.filter((o) => o.status === "rejected");
  assert.equal(fulfilled.length, 1, `Expected exactly 1 winning request, got ${fulfilled.length}`);
  assert.equal(rejected.length, concurrency - 1);
  for (const r of rejected) {
    assert.equal(r.reason.code, "23505", `Expected unique violation 23505, got ${r.reason.code}`);
  }

  console.log(`PASS: ${concurrency} concurrent connections -> ${concurrency} unique gap-free serials, 1 idempotent request winner.`);
} finally {
  // Clean up test tenant (cascades all synthetic rows)
  await pool.query(`delete from public.tenants where id = $1`, [tenantId]).catch(() => {});
  await pool.end();
}
