import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Rpc } from "@/lib/db/rpc";
import { createRealDb, pgEnabled } from "./pgReal";
import { DAY, G, SEED_SQL, TA, U, commsKit, type Exec, type Row } from "./comms-fixture";

/**
 * Real multi-connection PostgreSQL tests for Module 18. They run only when COMMS_PG_URL names a LOCAL disposable server
 * (for example postgres://postgres@127.0.0.1:54331/postgres). Every worker is its own backend process, so row locks, advisory locks and
 * lease races behave as in production. PGlite is single-connection and cannot test any of this.
 */
const settle = <T,>(ps: Promise<T>[]) => Promise.allSettled(ps);
const ok = (rs: PromiseSettledResult<unknown>[]) => rs.filter((r) => r.status === "fulfilled").length;
const codes = (rs: PromiseSettledResult<unknown>[]) => rs.map((r) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : null)).filter(Boolean) as string[];
const info = (rs: PromiseSettledResult<unknown>[]) => JSON.stringify(rs.map((r) => (r.status === "rejected" ? String((r.reason as Error).message) : "ok")));

type PgConn = { query(sql: string, p?: unknown[]): Promise<{ rows: Row[]; fields?: Array<{ name: string }> }> };
/** The app's RPC call as service_role on one real connection (each call is its own transaction, like PostgREST). */
function pgRpc(c: PgConn): Rpc {
  return { async rpc(fn, args = {}) {
    const keys = Object.keys(args);
    const params = keys.map((k) => { const v = args[k]; return v && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : v; });
    try {
      await c.query("begin"); await c.query("set local role service_role");
      const res = await c.query(`select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, params);
      await c.query("commit");
      if (res.fields?.length === 1 && res.fields[0]!.name === fn) return { data: res.rows[0]?.[fn] ?? null, error: null };
      return { data: res.rows, error: null };
    } catch (e) {
      await c.query("rollback").catch(() => undefined);
      const err = e as { code?: string; message: string }; return { data: null, error: { code: err.code, message: err.message } };
    }
  } };
}

describe.skipIf(!pgEnabled)("Module 18 concurrency (real PostgreSQL, separate connections)", () => {
  let real: Awaited<ReturnType<typeof createRealDb>>;
  let admin: ReturnType<typeof commsKit>; const workers: ReturnType<typeof commsKit>[] = []; let adminX: Exec;
  const N = 8;
  const mk = async () => { const c = (await real.conn()) as unknown as PgConn; const x: Exec = { q: async <T = Row,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; return { kit: commsKit(pgRpc(c), x), x }; };

  beforeAll(async () => {
    real = await createRealDb();
    const a = await mk(); adminX = a.x; admin = a.kit;
    await adminX.q(SEED_SQL);
    await admin.template("notice", "in_app", "service", "Hello {{name}}", ["name"]);
    for (let i = 0; i < N; i++) workers.push((await mk()).kit);
  }, 240_000);
  afterAll(async () => { await real?.drop(); }, 60_000);
  const clear = () => adminX.q(`update public.comms_outbox set status = 'cancelled', claim_token = null, lease_expires_at = null where status in ('queued','claimed')`);
  const staffUsers = [U.p1, U.p2, U.staff, U.teacher, U.parent1, U.parent2];   // six recipients keep every one under the 10-a-day limit

  it("eight workers draining one queue: every message is claimed by exactly one worker", async () => {
    await clear();
    await admin.template("many.t", "in_app", "transactional", "Note {{name}}", ["name"]);
    for (let i = 0; i < 24; i++) await admin.enqueue({ tpl: "many.t", category: "transactional", kind: "user", id: staffUsers[i % 6], dedupe: admin.key("many") });
    const rs = await settle(workers.map((w) => w.claim(6, DAY, ["in_app"])));
    expect(ok(rs), info(rs)).toBe(N);
    const ids = rs.flatMap((r) => (r.status === "fulfilled" ? r.value.map((x) => x.id as string) : []));
    expect(ids.length).toBe(24); expect(new Set(ids).size).toBe(24);                       // none claimed twice
    expect((await adminX.q(`select count(*)::int n from public.comms_outbox where status = 'claimed'`))[0]!.n).toBe(24);
  });

  it("a crashed worker's expired lease is taken by exactly one of several racing workers", async () => {
    await clear();
    const m = await admin.enqueue({ dedupe: admin.key("crash") });
    await workers[0]!.claim(5, DAY, ["in_app"]);
    const later = "2026-12-19T06:40:00Z";
    const rs = await settle(workers.slice(1).map((w) => w.claim(5, later, ["in_app"])));
    const won = rs.flatMap((r) => (r.status === "fulfilled" ? r.value.filter((x) => x.id === m.id) : []));
    expect(won).toHaveLength(1); expect(won[0]!.attempt).toBe(2);
  });

  it("two workers reporting the same claim: exactly one settles it, the other is refused, and the user is notified once", async () => {
    await clear();
    const m = await admin.enqueue({ dedupe: admin.key("report") });
    const it = (await workers[0]!.claim(5, DAY, ["in_app"]))[0]!;
    const rs = await settle(workers.slice(0, 6).map((w) => w.R("comms_outbox_report_v1", { p_id: m.id, p_claim_token: it.claim_token, p_outcome: "sent", p_rendered: { title: "OnceOnly", body: "Hi" } })));
    expect(ok(rs), info(rs)).toBe(1); expect(codes(rs).every((c) => c === "P0409")).toBe(true);
    expect((await adminX.q(`select count(*)::int n from public.in_app_notifications where title = 'OnceOnly'`))[0]!.n).toBe(1);
  });

  it("the same dedupe key from eight connections creates one message and is counted once against the quota", async () => {
    await clear();
    const before = (await adminX.q(`select coalesce(sum(used), 0)::int n from public.comms_usage_daily where tenant_id = $1 and channel = 'in_app'`, [TA]))[0]!.n;
    const key = admin.key("dup");
    const rs = await settle(workers.map((w) => w.enqueue({ dedupe: key, id: G.g2 })));
    expect(ok(rs), info(rs)).toBe(N);
    const ids = new Set(rs.map((r) => (r.status === "fulfilled" ? r.value.id : "x")));
    expect(ids.size).toBe(1);
    expect((await adminX.q(`select count(*)::int n from public.comms_outbox where dedupe_key = $1`, [key]))[0]!.n).toBe(1);
    const after = (await adminX.q(`select coalesce(sum(used), 0)::int n from public.comms_usage_daily where tenant_id = $1 and channel = 'in_app'`, [TA]))[0]!.n;
    expect(after - before).toBe(1);
  });

  it("an emergency released from eight connections at once fans out exactly once", async () => {
    const e = await admin.R("comms_emergency_create_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_title: "Closure", p_body: "Closed today", p_severity: "critical", p_audience_type: "all_school", p_filter: {}, p_channels: ["in_app", "sms"], p_source_type: null, p_source_ref: null });
    await admin.R("comms_emergency_decide_v1", { p_tenant_id: TA, p_actor_id: U.p2, p_id: e.id, p_approve: true, p_note: null });
    const rs = await settle(workers.map((w) => w.R("comms_emergency_release_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_id: e.id, p_now: DAY })));
    expect(ok(rs), info(rs)).toBe(N);
    const fresh = rs.filter((r) => r.status === "fulfilled" && r.value.replayed === false);
    expect(fresh).toHaveLength(1);
    expect((await adminX.q(`select count(*)::int n from public.comms_outbox where emergency_id = $1`, [e.id]))[0]!.n).toBe(4);   // 2 guardians x 2 channels
  });

  it("an approval and a rejection racing: one decision wins and the row stays consistent", async () => {
    const e = await admin.R("comms_emergency_create_system_v1", { p_tenant_id: TA, p_title: "Bus", p_body: "Route delayed", p_severity: "high", p_audience_type: "all_school", p_filter: {}, p_channels: ["in_app"], p_source_type: "t", p_source_ref: admin.key("inc") });
    const rs = await settle([workers[0]!.R("comms_emergency_decide_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: e.id, p_approve: true, p_note: null }),
      workers[1]!.R("comms_emergency_decide_v1", { p_tenant_id: TA, p_actor_id: U.p2, p_id: e.id, p_approve: false, p_note: null })]);
    expect(ok(rs), info(rs)).toBe(1); expect(codes(rs)).toEqual(["P0409"]);
    const row = (await adminX.q(`select status, decided_by from public.comms_emergencies where id = $1`, [e.id]))[0]!;
    expect(["approved", "rejected"]).toContain(row.status); expect([U.p1, U.p2]).toContain(row.decided_by);
  });

  it("parallel wrong verification codes are counted exactly: five burn the code, even sent from eight connections", async () => {
    const c = await admin.R("comms_contact_register_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_owner_kind: "guardian", p_owner_id: G.g1, p_channel: "email", p_value: "race@example.test" });
    await admin.R("comms_contact_code_issue_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_contact_id: c.id, p_code_hash: "a".repeat(64), p_ttl_seconds: 600, p_now: new Date().toISOString() });
    const rs = await settle(workers.map((w) => w.R("comms_contact_verify_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_contact_id: c.id, p_code_hash: "b".repeat(64), p_now: new Date().toISOString() })));
    expect(ok(rs), info(rs)).toBe(N);
    expect((await adminX.q(`select code_attempts, code_hash from public.comms_contact_points where id = $1`, [c.id]))[0]).toEqual({ code_attempts: 5, code_hash: null });
    expect(await admin.R("comms_contact_verify_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_contact_id: c.id, p_code_hash: "a".repeat(64), p_now: new Date().toISOString() })).toMatchObject({ verified: false });
  });

  it("campaigns: eight connections creating and cancelling campaigns queue each message once, and a cancelled campaign never releases", async () => {
    await admin.template("cmp.notice", "in_app", "service", "Hi {{name}}", ["name"], { subject: "Notice" });
    const mk = (w: ReturnType<typeof commsKit>, i: number) => w.R("comms_campaign_create_v1", { p_tenant_id: TA, p_actor_id: U.staff, p_name: `C${i}`, p_template_key: "cmp.notice", p_category: "service", p_channels: ["in_app"], p_locale: "en", p_variables: { name: "P" },
      p_audience_type: "all_guardians", p_audience_filter: {}, p_send_at: "2027-01-10T06:30:00Z", p_now: DAY });
    const made = await settle(workers.map((w, i) => mk(w, i)));
    expect(ok(made), info(made)).toBe(N);
    const ids = made.map((m) => (m as PromiseFulfilledResult<{ id: string }>).value.id);
    expect((await adminX.q(`select count(*)::int n from public.comms_outbox where source_type = 'campaign'`))[0]!.n).toBe(N * 2); // two guardians in school A, eight campaigns
    const cancels = await settle(workers.map((w) => w.R("comms_campaign_cancel_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_id: ids[0] })));
    expect(ok(cancels), info(cancels)).toBe(N);
    expect((await adminX.q(`select count(*)::int n from public.comms_outbox where dedupe_key like $1 and status = 'cancelled'`, [`campaign:${ids[0]}:%`]))[0]!.n).toBe(2);
    const claimed = await admin.claim(500, "2027-01-11T00:00:00Z");
    expect(claimed.length).toBeGreaterThan(0); // the other seven campaigns are released once their time has come
    expect((await adminX.q(`select count(*)::int n from public.comms_outbox where dedupe_key like $1 and status = 'claimed'`, [`campaign:${ids[0]}:%`]))[0]!.n).toBe(0);
  });

  it("parallel template versions of one key get distinct consecutive numbers, and the audit chain is intact after all the races", async () => {
    const rs = await settle(workers.map((w) => w.R("comms_tpl_version_create_v1", { p_tenant_id: TA, p_actor_id: U.p1, p_key: "race.t", p_channel: "email", p_locale: "en", p_category: "service", p_subject: "S", p_body: "B", p_variable_keys: [] })));
    expect(ok(rs), info(rs)).toBe(N);
    expect((await adminX.q(`select version from public.comms_template_versions where template_key = 'race.t' order by version`)).map((r) => r.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const v = await admin.R("comms_audit_verify_v1", { p_tenant_id: TA, p_actor_id: U.p1 });
    expect(v.intact, JSON.stringify(v)).toBe(true); expect(v.checked).toBeGreaterThan(15);
  });
});
