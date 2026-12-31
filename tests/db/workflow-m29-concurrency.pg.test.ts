import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, TB, U, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 29 on real PostgreSQL with separate connections: the whole migration chain replays, the workflow tables and functions are locked down
 * and append-only where promised, and racing workers, ticks, ingesters and decisions end in one consistent state with every effect once.
 * Synthetic data only; local disposable server only.
 */
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
const PRIN = U.principal, PRIN2 = U.principal2, ACCT = U.accountant, TEACH = U.teacher;
const TABLES = ["wf_approval_assignees", "wf_approvals", "wf_components", "wf_definitions", "wf_delegations", "wf_event_cursor", "wf_events", "wf_policy", "wf_run_steps", "wf_runs", "wf_schedules", "wf_sla_policies", "wf_tasks", "wf_versions"];
const JSONB = new Set(["p", "p_spec", "p_payload", "p_steps"]);
const INTS = new Set(["p_limit", "p_days", "p_due_minutes"]);

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const cast = (k: string) => (JSONB.has(k) ? "jsonb" : k === "p_approve" ? "boolean" : INTS.has(k) ? "integer" : /^p_(campus_ids)$/.test(k) ? "uuid[]" : /^p_([a-z]+_)?(id|def_id|version_id|run_id|approval_id|task_id|campus_id|actor_id|tenant_id|user_id|delegate_id|delegation_id|run_as|from_version)$/.test(k) ? "uuid" : k === "p_ends_at" ? "timestamptz" : "text");
  const rpc = async (x: Exec, fn: string, actor: string | null, args: Record<string, unknown> = {}, tenant: string | null = TA) => {
    const params: unknown[] = [], parts: string[] = [];
    if (tenant) { params.push(tenant); parts.push(`p_tenant_id => $${params.length}::uuid`); }
    if (actor) { params.push(actor); parts.push(`p_actor_id => $${params.length}::uuid`); }
    for (const k of Object.keys(args)) { params.push(JSONB.has(k) ? JSON.stringify(args[k]) : args[k]); parts.push(`${k} => $${params.length}::${cast(k)}`); }
    return (await x.q<{ r: Record<string, any> }>(`select public.${fn}(${parts.join(", ")}) as r`, params))[0]!.r; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  const engine = async (x: Exec, fn: string, args: Record<string, unknown> = {}) => {
    const keys = Object.keys(args);
    return (await x.q<{ r: Record<string, any> }>(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}::${cast(k)}`).join(", ")}) as r`, keys.map((k) => args[k])))[0]!.r; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { real, first, conns, rpc, engine };
}

describe.skipIf(!pgEnabled)("Module 29 workflow automation (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  let n = 0;
  afterAll(async () => { await w?.real.drop(); });
  const notes = async (user: string, like: string) => (await w.first.q<{ n: number }>(`select count(*)::int n from public.in_app_notifications where user_id = '${user}' and title like '${like}'`))[0]!.n;
  const publish = async (spec: Record<string, unknown>, tenant = TA, maker = PRIN, checker = PRIN2) => {
    const d = await w.rpc(w.first, "wf_def_create_v1", maker, { p_key: `pg_${++n}`, p_name: `Race ${n}`, p_description: null, p_kind: "workflow", p_campus_ids: [], p_spec: spec, p_run_as: maker }, tenant);
    await w.rpc(w.first, "wf_version_submit_v1", maker, { p_version_id: d.version_id }, tenant);
    await w.rpc(w.first, "wf_version_decide_v1", checker, { p_version_id: d.version_id, p_approve: true, p_note: "ok" }, tenant);
    return d.id as string;
  };
  const notify = (user: string, title: string, next: string | null = null) => ({ type: "action", action: "notify.in_app", params: { user_id: user, title }, next });
  const waitThenNotify = (title: string) => ({ trigger: { type: "manual" }, start: "w", steps: { w: { type: "wait", minutes: 1, next: "n" }, n: notify(TEACH, title) } });
  const due = async (defId: string) => {
    await w.first.q(`update public.wf_run_steps set next_attempt_at = now() where run_id in (select id from public.wf_runs where definition_id = '${defId}') and kind = 'wait'`);
    await w.first.q(`update public.wf_runs set next_run_at = now() where definition_id = '${defId}' and status in ('pending', 'waiting')`);
  };

  it("the whole migration chain replays; workflow tables are locked down, the log is append-only, and every function is service-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname like 'wf\\_%'`);
    expect(rows.map((r) => r.relname).sort()).toEqual(TABLES);
    for (const r of rows) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    expect(await w.first.q(`select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name like 'wf\\_%' and grantee in ('anon', 'authenticated', 'PUBLIC')`)).toHaveLength(0);
    const open = await w.first.q(`select p.proname from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and p.proname like 'wf\\_%' and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(open).toEqual([]);
    const def = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { type: "noop" } } });
    await w.rpc(w.first, "wf_run_start_v1", PRIN, { p_def_id: def, p_payload: {} });
    await expect(w.first.q(`update public.wf_events set action = 'tampered' where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`delete from public.wf_events where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`truncate public.wf_events`)).rejects.toThrow();
    await expect(w.first.q(`update public.wf_versions set spec = '{"x":1}'::jsonb where definition_id = '${def}'`)).rejects.toThrow();
  });

  it("eight workers racing over forty due runs: every run finishes once, every message is sent once", async () => {
    const def = await publish(waitThenNotify("RACE-WORKER"));
    for (let i = 0; i < 40; i++) await w.rpc(w.first, "wf_run_start_v1", PRIN, { p_def_id: def, p_payload: { i }, p_idempotency_key: `race-w-${i}-${def}` });
    await due(def);
    const results = await Promise.allSettled(w.conns.flatMap((c, i) => [0, 1, 2].map(() => w.engine(c, "wf_work_v1", { p_worker: `w${i}`, p_limit: 15 }))));
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(await w.first.q(`select 1 from public.wf_runs where definition_id = '${def}' and status = 'completed'`)).toHaveLength(40);
    expect(await w.first.q(`select 1 from public.wf_runs where definition_id = '${def}' and status not in ('completed')`)).toHaveLength(0);
    const steps = await w.first.q<{ c: number }>(`select count(*)::int c from public.wf_run_steps s join public.wf_runs r on r.id = s.run_id where r.definition_id = '${def}' and s.step_key = 'n' and s.status = 'done'`);
    expect(steps[0]!.c).toBe(40);
    expect(await notes(TEACH, "RACE-WORKER")).toBe(40);
  });

  it("a starter retried with the same key makes one run; eight at once make one run", async () => {
    const def = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: notify(TEACH, "ONCE-ONLY") } });
    const r = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "wf_run_start_v1", PRIN, { p_def_id: def, p_payload: {}, p_idempotency_key: "same-key-0001" })));
    expect(r.filter((x) => x.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(await w.first.q(`select 1 from public.wf_runs where definition_id = '${def}'`)).toHaveLength(1);
    expect(await notes(TEACH, "ONCE-ONLY")).toBe(1);
  });

  it("six ingesters racing over twenty events start each run once", async () => {
    const def = await publish({ trigger: { type: "event", event_type: "race.event" }, start: "s1", steps: { s1: notify(TEACH, "RACE-INGEST") } });
    for (let i = 0; i < 20; i++) await w.first.q(`select public.emit_domain_event($1, 'race.event', '{}'::jsonb, $2)`, [TA, `race-ev-${i}`]);
    const r = await Promise.allSettled(w.conns.slice(0, 6).map((c) => w.engine(c, "wf_ingest_v1", { p_limit: 500 })));
    expect(r.every((x) => x.status === "fulfilled")).toBe(true);
    await w.engine(w.first, "wf_ingest_v1", { p_limit: 500 });
    await Promise.all(w.conns.slice(0, 4).map((c, i) => w.engine(c, "wf_work_v1", { p_worker: `i${i}`, p_limit: 30 })));
    expect(await w.first.q(`select 1 from public.wf_runs where definition_id = '${def}'`)).toHaveLength(20);
    expect(await notes(TEACH, "RACE-INGEST")).toBe(20);
  });

  it("a worker that dies mid-run leaves nothing half done: its run is skipped while locked and finished exactly once afterwards", async () => {
    const def = await publish({ trigger: { type: "manual" }, start: "w", steps: { w: { type: "wait", minutes: 1, next: "a" }, a: notify(TEACH, "CRASH-A", "b"), b: notify(TEACH, "CRASH-B") } });
    const runs: string[] = [];
    for (let i = 0; i < 3; i++) runs.push((await w.rpc(w.first, "wf_run_start_v1", PRIN, { p_def_id: def, p_payload: {}, p_idempotency_key: `crash-${i}-${def}` })).id);
    await due(def);
    const holder = w.conns[7]!;
    await holder.q("begin");
    await holder.q(`select id from public.wf_runs where id = '${runs[0]}' for update`);
    await w.engine(w.conns[0]!, "wf_work_v1", { p_worker: "survivor", p_limit: 10 });
    const done = await w.first.q<{ id: string; status: string }>(`select id, status from public.wf_runs where definition_id = '${def}'`);
    expect(done.find((r) => r.id === runs[0])!.status).toBe("waiting");
    expect(done.filter((r) => r.id !== runs[0]).every((r) => r.status === "completed")).toBe(true);
    await holder.q("rollback"); // the crashed worker's transaction is gone with all its work
    await w.engine(w.conns[1]!, "wf_work_v1", { p_worker: "second", p_limit: 10 });
    await w.engine(w.conns[2]!, "wf_work_v1", { p_worker: "third", p_limit: 10 });
    expect((await w.first.q<{ status: string }>(`select status from public.wf_runs where id = '${runs[0]}'`))[0]!.status).toBe("completed");
    expect(await notes(TEACH, "CRASH-A")).toBe(3); expect(await notes(TEACH, "CRASH-B")).toBe(3);
  });

  it("two approvers deciding the same approval at once: one decision counts, the run moves on once", async () => {
    const def = await publish({ trigger: { type: "manual" }, start: "a", steps: { a: { type: "approval", title: "Race approval", chain: [{ approvers: { roles: ["principal", "accountant"] }, mode: "any" }], on_approved: "ok", on_rejected: "no" }, ok: notify(TEACH, "DECIDED-OK"), no: notify(TEACH, "DECIDED-NO") } });
    const run = await w.rpc(w.first, "wf_run_start_v1", PRIN, { p_def_id: def, p_payload: {} });
    const ap = (await w.first.q<{ id: string }>(`select id from public.wf_approvals where run_id = '${run.id}' and status = 'pending'`))[0]!.id;
    const eligible = (await w.first.q<{ user_id: string }>(`select user_id from public.wf_approval_assignees where approval_id = '${ap}'`)).map((x) => x.user_id);
    expect(eligible).toEqual(expect.arrayContaining([PRIN2, ACCT])); expect(eligible).not.toContain(PRIN);
    const r = await Promise.allSettled(Array.from({ length: 6 }, (_, i) => w.rpc(w.conns[i]!, "wf_approval_decide_v1", i % 2 ? PRIN2 : ACCT, { p_approval_id: ap, p_approve: true, p_reason: "fine" })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(r.filter((x) => x.status === "rejected").every((x) => code(x) === "P0409")).toBe(true);
    expect(await notes(TEACH, "DECIDED-OK")).toBe(1); expect(await notes(TEACH, "DECIDED-NO")).toBe(0);
    expect((await w.first.q<{ status: string }>(`select status from public.wf_runs where id = '${run.id}'`))[0]!.status).toBe("completed");
  });

  it("racing ticks fire a schedule once and escalate an overdue approval once per level", async () => {
    const sched = await publish({ trigger: { type: "schedule", kind: "interval", every_minutes: 15 }, start: "s1", steps: { s1: notify(TEACH, "RACE-SCHEDULE") } });
    await w.first.q(`update public.wf_schedules set next_fire_at = now() - interval '1 minute' where definition_id = '${sched}'`);
    const apd = await publish({ trigger: { type: "manual" }, start: "a", steps: { a: { type: "approval", title: "Race escalation", chain: [{ approvers: { roles: ["accountant"] }, due_minutes: 10 }], on_approved: "e", on_rejected: "e" }, e: { type: "end" } } });
    const run = await w.rpc(w.first, "wf_run_start_v1", PRIN, { p_def_id: apd, p_payload: {} });
    await w.first.q(`update public.wf_approvals set due_at = now() - interval '1 minute' where run_id = '${run.id}'`);
    const r = await Promise.allSettled(w.conns.map((c) => w.engine(c, "wf_tick_v1")));
    expect(r.every((x) => x.status === "fulfilled")).toBe(true);
    await w.engine(w.conns[0]!, "wf_work_v1", { p_worker: "t", p_limit: 20 });
    expect(await w.first.q(`select 1 from public.wf_runs where definition_id = '${sched}'`)).toHaveLength(1);
    expect(await notes(TEACH, "RACE-SCHEDULE")).toBe(1);
    expect((await w.first.q<{ escalation_level: number }>(`select escalation_level from public.wf_approvals where run_id = '${run.id}'`))[0]!.escalation_level).toBe(1);
    expect(await w.first.q(`select 1 from public.wf_events where run_id = '${run.id}' and action = 'approval.escalated'`)).toHaveLength(1);
  });

  it("another school can neither see, start nor decide anything of this school, even concurrently", async () => {
    const def = await publish({ trigger: { type: "manual" }, start: "s1", steps: { s1: { type: "noop" } } });
    const r = await Promise.allSettled(w.conns.slice(0, 4).flatMap((c) => [
      w.rpc(c, "wf_def_get_v1", U.principalB, { p_def_id: def }, TB), w.rpc(c, "wf_run_start_v1", U.principalB, { p_def_id: def, p_payload: {} }, TB)]));
    expect(r.every((x) => x.status === "rejected" && code(x) === "P0404")).toBe(true);
    expect(JSON.stringify(await w.rpc(w.first, "wf_def_list_v1", U.principalB, { p: {} }, TB))).not.toContain(def);
  });
});
