import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, type Exec } from "./lib-fixture";

/**
 * Module 38 on real PostgreSQL with separate connections. Racing callers must end in one consistent state: one ticket per idempotency key, distinct ticket numbers, one taker, one winner per
 * ticket version, one approval decision, one escalation per ticket stage and cycle. Synthetic data only; a local disposable server only. No message is sent and no mailbox is read.
 */
const PRIN = U.principal;
const uid = (n: number) => `d${String(n).padStart(7, "0")}-0000-4000-8000-0000000038a1`;
const X = { hadm: uid(1), svm: uid(2), svm2: uid(3), qm: uid(4), ag1: uid(5), ag2: uid(6), ag3: uid(7), req: uid(8), req2: uid(9) };
let seq = 0; const key = (p = "race") => `${p}-key-${++seq}-m38-idem`;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); const { seedLib } = await import("./lib-fixture"); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const users = Object.values(X);
  await first.q(`insert into auth.users (id) values ${users.map((u) => `('${u}')`).join(",")}`);
  await first.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ${users.map((u) => `('${TA}', '${u}', '${u === X.req || u === X.req2 ? "teacher" : "admin_staff"}', 'active')`).join(",")}`);
  await first.q(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${TA}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${TA}' and m.user_id in (${users.map((u) => `'${u}'`).join(",")})`);
  let campus = (await first.q<{ id: string }>(`select id from public.campuses where tenant_id = $1 order by created_at limit 1`, [TA]))[0]?.id;
  if (!campus) campus = (await first.q<{ id: string }>(`insert into public.campuses (tenant_id, code, name, status, is_primary, student_capacity) values ($1, 'main', 'Main', 'active', true, 100) returning id`, [TA]))[0]!.id;
  for (const [i, u] of users.entries()) await first.q(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ($1, $2, $3, $4, 'Officer', 'Admin', 'teaching', '2024-04-01', 'active')`, [TA, u, `H38-${i}`, `Synthetic ${i}`]);
  const j = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => (await x.q<{ r: Any }>(`select public.${name}($1, $2${sig}) r`, [TA, actor, ...extra]))[0]!.r;
  const tryj = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => { try { return { ok: await j(x, name, actor, sig, extra) }; } catch (e) { return { err: (e as { code?: string }).code }; } };
  const duty = (user: string, role: string) => j(first, "hdk_duty_assign_v1", PRIN, ", $3, $4, null", [user, role]);
  for (const [u, r] of [[X.hadm, "helpdesk_admin"], [X.svm, "service_manager"], [X.svm2, "service_manager"], [X.qm, "queue_manager"], [X.ag1, "agent"], [X.ag2, "agent"], [X.ag3, "agent"]] as const) await duty(u, r);
  const cat = await j(first, "hdk_category_create_v1", X.hadm, ", $3::jsonb", [JSON.stringify({ code: "RACE-IT", name: "Race IT", family: "it" })]);
  const team = await j(first, "hdk_team_create_v1", X.hadm, ", $3::jsonb", [JSON.stringify({ name: "Race team" })]);
  for (const u of [X.qm, X.ag1, X.ag2, X.ag3]) await j(first, "hdk_team_member_set_v1", X.hadm, ", $3, $4::jsonb", [team.id, JSON.stringify({ user_id: u, role: u === X.qm ? "lead" : "member" })]);
  const queue = await j(first, "hdk_queue_create_v1", X.hadm, ", $3::jsonb", [JSON.stringify({ name: "Race queue", team_id: team.id })]);
  const pol = await j(first, "hdk_sla_policy_create_v1", X.hadm, ", $3::jsonb", [JSON.stringify({ name: "Race policy", targets: [{ priority: "low", first_response_min: 120, resolution_min: 960 }, { priority: "normal", first_response_min: 60, resolution_min: 480 }, { priority: "high", first_response_min: 30, resolution_min: 240 }, { priority: "urgent", first_response_min: 15, resolution_min: 120 }] })]);
  const svc = await j(first, "hdk_service_create_v1", X.hadm, ", $3::jsonb", [JSON.stringify({ code: "RACE-SV", name: "Race service", category_id: cat.id, queue_id: queue.id, sla_policy_id: pol.id, eligible: ["staff"] })]);
  const svcApproval = await j(first, "hdk_service_create_v1", X.hadm, ", $3::jsonb", [JSON.stringify({ code: "RACE-AP", name: "Race approval service", category_id: cat.id, queue_id: queue.id, sla_policy_id: pol.id, eligible: ["staff"], approval_required: true })]);
  const create = (x: Exec, requester: string, service: string, k: string) => tryj(x, "hdk_ticket_create_v1", requester, ", $3::jsonb, $4", [JSON.stringify({ campus_id: campus, service_id: service, subject: "Race ticket", description: "Synthetic" }), k]);
  const fresh = async (service = svc.id, requester = X.req) => { const t = await create(first, requester, service, key("t")); if (!t.ok) throw new Error(`create failed ${t.err}`); return t.ok as Any; };
  const ver = async (id: string) => (await first.q<{ version: number }>(`select version from public.hdk_tickets where id = $1`, [id]))[0]!.version;
  const acked = async () => { const t = await fresh(); await j(first, "hdk_ticket_acknowledge_v1", X.ag1, ", $3, $4", [t.id, await ver(t.id)]); return t.id as string; };
  return { real, first, conns, j, tryj, campus: campus!, svc, svcApproval, create, fresh, ver, acked };
}

describe.skipIf(!pgEnabled)("Module 38 campus helpdesk and service desk (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every table is locked down; every function is closed to anon and signed-in callers", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'hdk\\_%'`);
    expect(rows.length).toBe(27);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true);
      for (const role of ["anon", "authenticated"]) expect((await w.first.q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select,insert,update,delete') p`))[0]!.p, `${role} ${r.relname}`).toBe(false);
    }
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'hdk\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(70);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
  });

  it("history cannot be edited, deleted or truncated, and a ticket cannot be deleted or skip a state", async () => {
    const id = await w.acked();
    for (const sql of [`update public.hdk_audit set action = 'x1x'`, `delete from public.hdk_audit`, `truncate public.hdk_audit`, `update public.hdk_events set kind = 'x1x'`, `truncate public.hdk_events`,
      `truncate public.hdk_messages`, `truncate public.hdk_sla_events`, `truncate public.hdk_escalations`, `truncate public.hdk_assignments`]) await expect(w.first.q(sql), sql).rejects.toMatchObject({ code: "42501" });
    await expect(w.first.q(`delete from public.hdk_tickets where id = $1`, [id])).rejects.toBeTruthy();
    await expect(w.first.q(`update public.hdk_tickets set status = 'closed', resolution_code = 'fixed' where id = $1`, [id])).rejects.toBeTruthy();
  });

  it("eight identical create requests with one idempotency key make one ticket; eight different keys make eight tickets with eight different numbers", async () => {
    const k = key("idem");
    const res = await Promise.all(w.conns.map((c) => w.create(c, X.req, w.svc.id, k)));
    expect(res.every((r) => r.ok)).toBe(true); expect(new Set(res.map((r) => r.ok.id)).size).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hdk_tickets where idempotency_key = $1`, [k]))[0]!.n).toBe(1);
    const diff = await Promise.all(w.conns.map((c, i) => w.create(c, i % 2 ? X.req : X.req2, w.svc.id, key("diff"))));
    expect(diff.every((r) => r.ok)).toBe(true); expect(new Set(diff.map((r) => r.ok.ticket_no)).size).toBe(8); expect(new Set(diff.map((r) => r.ok.id)).size).toBe(8);
    const dup = await w.first.q<{ ticket_no: string; n: number }>(`select ticket_no, count(*)::int n from public.hdk_tickets group by ticket_no having count(*) > 1`); expect(dup).toEqual([]);
  });

  it("three agents taking the same ticket at once: exactly one takes it", async () => {
    const id = await w.acked(); const v = await w.ver(id);
    const res = await Promise.all([[w.conns[0]!, X.ag1], [w.conns[1]!, X.ag2], [w.conns[2]!, X.ag3]].map(([c, a]) => w.tryj(c as Exec, "hdk_ticket_take_v1", a as string, ", $3, $4", [id, v])));
    expect(res.filter((r) => r.ok).length).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hdk_assignments where ticket_id = $1`, [id]))[0]!.n).toBe(1);
    expect((await w.first.q<{ s: string }>(`select status s from public.hdk_tickets where id = $1`, [id]))[0]!.s).toBe("assigned");
  });

  it("two managers assigning the same ticket version at once: one assignment wins, the other sees a stale version", async () => {
    const id = await w.acked(); const v = await w.ver(id);
    const res = await Promise.all([w.tryj(w.conns[0]!, "hdk_ticket_assign_v1", X.hadm, ", $3, $4::jsonb", [id, JSON.stringify({ expected_version: v, user_id: X.ag1 })]), w.tryj(w.conns[1]!, "hdk_ticket_assign_v1", X.qm, ", $3, $4::jsonb", [id, JSON.stringify({ expected_version: v, user_id: X.ag2 })])]);
    expect(res.filter((r) => r.ok).length).toBe(1); expect(res.filter((r) => r.err).map((r) => r.err)).toEqual(["P0409"]);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hdk_assignments where ticket_id = $1`, [id]))[0]!.n).toBe(1);
  });

  it("several status changes on one version at once: one succeeds and the history shows one change", async () => {
    const id = await w.acked(); await w.j(w.first, "hdk_ticket_take_v1", X.ag1, ", $3, $4", [id, await w.ver(id)]);
    const v = await w.ver(id); const before = (await w.first.q<{ n: number }>(`select count(*)::int n from public.hdk_events where ticket_id = $1 and kind = 'status'`, [id]))[0]!.n;
    const res = await Promise.all(w.conns.slice(0, 4).map((c, i) => w.tryj(c, "hdk_ticket_status_v1", X.ag1, ", $3, $4, $5, $6", [id, i % 2 ? "awaiting_requester" : "in_progress", "Racing change", v])));
    expect(res.filter((r) => r.ok).length).toBe(1); expect(res.filter((r) => r.err).every((r) => r.err === "P0409")).toBe(true);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hdk_events where ticket_id = $1 and kind = 'status'`, [id]))[0]!.n).toBe(before + 1);
  });

  it("two approvers deciding one request at once: one decision is recorded", async () => {
    const t = await w.fresh(w.svcApproval.id);
    const pending = (await w.j(w.first, "hdk_approvals_v1", X.hadm, "")) as Any[]; const ap = pending.find((a) => a.ticket_id === t.id)!;
    const res = await Promise.all([w.tryj(w.conns[0]!, "hdk_approval_decide_v1", X.svm, ", $3, 'approved', 'First approver decision'", [ap.id]), w.tryj(w.conns[1]!, "hdk_approval_decide_v1", X.svm2, ", $3, 'rejected', 'Second approver decision'", [ap.id]),
      w.tryj(w.conns[2]!, "hdk_approval_decide_v1", X.req, ", $3, 'approved', 'The requester approves their own'", [ap.id])]);
    expect(res.filter((r) => r.ok && !r.ok.denied).length).toBe(1);
    const rows = await w.first.q<{ status: string; decided_by: string }>(`select status, decided_by from public.hdk_approvals where ticket_id = $1`, [t.id]);
    expect(rows.length).toBe(1); expect(rows[0]!.status).not.toBe("pending"); expect(rows[0]!.decided_by).not.toBe(X.req);
  });

  it("the sweep run by eight connections at once records each breach and escalation once", async () => {
    const id = await w.acked(); await w.j(w.first, "hdk_ticket_take_v1", X.ag1, ", $3, $4", [id, await w.ver(id)]);
    await w.first.q(`update public.hdk_tickets set sla_started_at = now() - interval '10 hours', fr_due = now() - interval '9 hours', res_due = now() - interval '2 hours' where id = $1`, [id]);
    const res = await Promise.all(w.conns.map(async (c) => { try { return { ok: (await c.q<{ r: Any }>(`select public.hdk_sweep_v1($1) r`, [TA]))[0]!.r }; } catch (e) { return { err: (e as { code?: string }).code }; } }));
    expect(res.every((r) => r.ok), JSON.stringify(res.filter((r) => r.err))).toBe(true);
    const esc = await w.first.q<{ cause: string; n: number }>(`select cause, count(*)::int n from public.hdk_escalations where ticket_id = $1 group by cause`, [id]);
    expect(esc.map((e) => e.cause)).toEqual(expect.arrayContaining(["first_response_breached", "resolution_breached"])); for (const e of esc) expect(e.n, e.cause).toBe(1);
    const ev = await w.first.q<{ kind: string; n: number }>(`select kind, count(*)::int n from public.hdk_sla_events where ticket_id = $1 and kind like 'breached%' group by kind`, [id]); for (const e of ev) expect(e.n, e.kind).toBe(1);
    await w.first.q(`select public.hdk_sweep_v1($1)`, [TA]);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.hdk_escalations where ticket_id = $1`, [id]))[0]!.n).toBe(esc.reduce((a, b) => a + b.n, 0));
    const t = (await w.first.q<Any>(`select fr_result, escalation_level from public.hdk_tickets where id = $1`, [id]))[0]!; expect(t.fr_result).toBe("breached"); expect(t.escalation_level).toBeGreaterThanOrEqual(2);
  });
});
