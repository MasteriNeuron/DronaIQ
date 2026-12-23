import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, type Exec } from "./lib-fixture";

/**
 * Module 36 on real PostgreSQL with separate connections. Racing callers must end in one consistent state: one active assignment per device, one device per tag and serial,
 * one asset per idempotency key, one retirement, seats never over-issued, unique ticket numbers, a reminder queued once. Synthetic data only; a local disposable server only.
 * No message is sent, no vendor or MDM is contacted and no licence key is handled.
 */
const PRIN = U.principal;
const uid = (n: number) => `d${String(n).padStart(7, "0")}-0000-4000-8000-0000000036a1`;
const X = { mgr: uid(1), mgr2: uid(2), admin: uid(3), admin2: uid(4), tech: uid(5), reporter: uid(6) };
let seq = 0; const key = (p = "race") => `${p}-key-${++seq}-m36-idem`;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); const { seedLib } = await import("./lib-fixture"); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const users = Object.values(X);
  await first.q(`insert into auth.users (id) values ${users.map((u) => `('${u}')`).join(",")}`);
  await first.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ${users.map((u) => `('${TA}', '${u}', 'admin_staff', 'active')`).join(",")}`);
  await first.q(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${TA}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${TA}' and m.user_id in (${users.map((u) => `'${u}'`).join(",")})`);
  let campus = (await first.q<{ id: string }>(`select id from public.campuses where tenant_id = $1 order by created_at limit 1`, [TA]))[0]?.id;
  if (!campus) campus = (await first.q<{ id: string }>(`insert into public.campuses (tenant_id, code, name, status, is_primary, student_capacity) values ($1, 'main', 'Main', 'active', true, 100) returning id`, [TA]))[0]!.id;
  const staff = await Promise.all(Array.from({ length: 8 }, (_, i) => first.q<{ id: string }>(`insert into public.staff_profiles (tenant_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ($1, $2, $3, 'Teacher', 'Science', 'teaching', '2024-04-01', 'active') returning id`, [TA, `RACE-${i}`, `Synthetic Staff ${i}`]).then((r) => r[0]!.id)));
  const j = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => (await x.q<{ r: Any }>(`select public.${name}($1, $2${sig}) r`, [TA, actor, ...extra]))[0]!.r;
  const tryj = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => { try { return { ok: await j(x, name, actor, sig, extra) }; } catch (e) { return { err: (e as { code?: string }).code }; } };
  const duty = (user: string, role: string) => j(first, "itm_duty_assign_v1", PRIN, ", $3, $4, null, null", [user, role]);
  await duty(X.mgr, "asset_manager"); await duty(X.mgr2, "asset_manager"); await duty(X.admin, "it_admin"); await duty(X.admin2, "it_admin"); await duty(X.tech, "technician");
  const create = (x: Exec, actor: string, p: Any) => tryj(x, "itm_asset_create_v1", actor, ", $3::jsonb", [JSON.stringify({ campus_id: campus, name: "Synthetic laptop", type: "laptop", ...p })]);
  const avail = async (tag: string) => {
    const a = (await create(first, X.mgr, { asset_tag: tag })).ok;
    await j(first, "itm_asset_transition_v1", X.mgr, ", $3, $4, null, null", [a.id, "configured"]); await j(first, "itm_asset_transition_v1", X.mgr, ", $3, $4, null, null", [a.id, "available"]);
    return a as Any;
  };
  return { real, first, conns, j, tryj, create, avail, campus: campus!, staff };
}

describe.skipIf(!pgEnabled)("Module 36 IT assets (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every table is locked down; every function is closed to anon and signed-in callers", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'itm\\_%'`);
    expect(rows.length).toBe(23);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true);
      for (const role of ["anon", "authenticated"]) expect((await w.first.q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select,insert,update,delete') p`))[0]!.p, `${role} ${r.relname}`).toBe(false);
    }
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'itm\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(70);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
  });

  it("append-only history cannot be edited or deleted, even by the table owner's own session", async () => {
    const a = await w.avail("AO-001");
    for (const sql of [`update public.itm_lifecycle set to_state = 'disposed'`, `delete from public.itm_lifecycle`, `delete from public.itm_audit`, `update public.itm_audit set action = 'x1x'`, `truncate public.itm_lifecycle`, `truncate public.itm_audit`]) {
      await expect(w.first.q(sql), sql).rejects.toMatchObject({ code: expect.stringMatching(/42501|0A000/) });
    }
    expect(a.id).toBeTruthy();
  });

  it("eight callers registering the same tag at once: one device, seven refusals", async () => {
    const out = await Promise.all(w.conns.map((c) => w.create(c, X.mgr, { asset_tag: "RACE-TAG-1" })));
    expect(out.filter((o) => o.ok).length, JSON.stringify(out)).toBe(1); expect(out.filter((o) => o.err === "23505").length).toBe(7);
    expect((await w.first.q(`select 1 from public.itm_assets where lower(asset_tag) = 'race-tag-1'`)).length).toBe(1);
  });

  it("the same serial number under different tags races to one device", async () => {
    const out = await Promise.all(w.conns.map((c, i) => w.create(c, X.mgr, { asset_tag: `RACE-SER-${i}`, manufacturer: "Acme", serial_no: "RACESERIAL001" })));
    expect(out.filter((o) => o.ok).length, JSON.stringify(out)).toBe(1); expect(out.filter((o) => o.err === "23505").length).toBe(7);
  });

  it("eight callers sending the same registration key make one device", async () => {
    const k = key("reg");
    const out = await Promise.all(w.conns.map((c) => w.create(c, X.mgr, { asset_tag: "RACE-IDEM-1", idempotency_key: k })));
    expect(out.every((o) => o.ok), JSON.stringify(out)).toBe(true); expect(new Set(out.map((o) => o.ok.id)).size).toBe(1);
    expect((await w.first.q(`select 1 from public.itm_assets where idempotency_key = $1`, [k])).length).toBe(1);
  });

  it("eight managers assigning one device to eight people at once: exactly one assignment", async () => {
    const a = await w.avail("RACE-ASG-1");
    const out = await Promise.all(w.conns.map((c, i) => w.tryj(c, "itm_assign_v1", i % 2 ? X.mgr : X.mgr2, ", $3, $4::jsonb", [a.id, JSON.stringify({ kind: "staff", staff_id: w.staff[i], issue_condition: "good", idempotency_key: key("asg") })])));
    expect(out.filter((o) => o.ok?.status === "active").length, JSON.stringify(out)).toBe(1); expect(out.filter((o) => o.err === "P0409").length).toBe(7);
    expect((await w.first.q(`select 1 from public.itm_assignments where asset_id = $1 and status = 'active'`, [a.id])).length).toBe(1);
  });

  it("the same assignment key from eight connections: one assignment, one answer", async () => {
    const a = await w.avail("RACE-ASG-2"); const k = key("asg");
    const out = await Promise.all(w.conns.map((c) => w.tryj(c, "itm_assign_v1", X.mgr, ", $3, $4::jsonb", [a.id, JSON.stringify({ kind: "staff", staff_id: w.staff[0], issue_condition: "good", idempotency_key: k })])));
    expect(out.every((o) => o.ok), JSON.stringify(out)).toBe(true); expect(new Set(out.map((o) => o.ok.id)).size).toBe(1);
    expect((await w.first.q(`select 1 from public.itm_assignments where idempotency_key = $1`, [k])).length).toBe(1);
  });

  it("racing transfers leave one active holder and a complete chain of closed assignments", async () => {
    const a = await w.avail("RACE-TR-1");
    await w.j(w.first, "itm_assign_v1", X.mgr, ", $3, $4::jsonb", [a.id, JSON.stringify({ kind: "staff", staff_id: w.staff[0], issue_condition: "good", idempotency_key: key("asg") })]);
    const out = await Promise.all(w.conns.slice(0, 6).map((c, i) => w.tryj(c, "itm_transfer_v1", X.mgr, ", $3, $4::jsonb", [a.id, JSON.stringify({ kind: "staff", staff_id: w.staff[i + 1], issue_condition: "good", reason: "Racing transfer test", idempotency_key: key("tr") })])));
    const ok = out.filter((o) => o.ok?.status === "active").length; expect(ok, JSON.stringify(out)).toBeGreaterThanOrEqual(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.itm_assignments where asset_id = $1 and status = 'active'`, [a.id]))[0]!.n).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.itm_assignments where asset_id = $1 and status = 'transferred'`, [a.id]))[0]!.n).toBe(ok);
    expect((await w.first.q<{ lifecycle: string }>(`select lifecycle from public.itm_assets where id = $1`, [a.id]))[0]!.lifecycle).toBe("assigned");
  });

  it("two administrators approving the same retirement at once: one retirement, one refusal", async () => {
    const a = await w.avail("RACE-RET-1");
    await w.j(w.first, "itm_retire_request_v1", X.mgr, ", $3, 'Beyond economical repair'", [a.id]);
    const out = await Promise.all([0, 1, 2, 3].map((i) => w.tryj(w.conns[i]!, "itm_retire_decide_v1", i % 2 ? X.admin : X.admin2, ", $3, true, null", [a.id])));
    expect(out.filter((o) => o.ok?.lifecycle === "retired").length, JSON.stringify(out)).toBe(1); expect(out.filter((o) => o.err === "P0409").length).toBe(3);
    expect((await w.first.q(`select 1 from public.itm_lifecycle where asset_id = $1 and to_state = 'retired'`, [a.id])).length).toBe(1);
  });

  it("licence seats are never over-issued, however many installs race", async () => {
    const sw = await w.j(w.first, "itm_software_save_v1", X.mgr, ", $3::jsonb", [JSON.stringify({ name: "Synthetic Race Tool", version: "1" })]);
    const lic = await w.j(w.first, "itm_licence_save_v1", X.mgr, ", $3::jsonb", [JSON.stringify({ software_id: sw.id, licence_type: "per_device", seats: 2, valid_to: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10) })]);
    const devs = await Promise.all(Array.from({ length: 6 }, (_, i) => w.avail(`RACE-LIC-${i}`)));
    const out = await Promise.all(devs.map((d, i) => w.tryj(w.conns[i]!, "itm_install_record_v1", X.mgr, ", $3, $4::jsonb", [lic.id, JSON.stringify({ asset_id: d.id })])));
    expect(out.filter((o) => o.ok).length, JSON.stringify(out)).toBe(2); expect(out.filter((o) => o.err === "22023").length).toBe(4);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.itm_installs where licence_id = $1 and removed_on is null`, [lic.id]))[0]!.n).toBe(2);
  });

  it("parallel service requests get unique ticket numbers; the same key is one request", async () => {
    const a = await w.avail("RACE-TK-1");
    const out = await Promise.all(w.conns.map((c) => w.tryj(c, "itm_ticket_create_v1", X.mgr, ", $3::jsonb", [JSON.stringify({ asset_id: a.id, title: "Synthetic parallel fault", idempotency_key: key("tk") })])));
    expect(out.every((o) => o.ok), JSON.stringify(out)).toBe(true); expect(new Set(out.map((o) => o.ok.ticket_no)).size).toBe(8);
    const k = key("tk");
    const same = await Promise.all(w.conns.map((c) => w.tryj(c, "itm_ticket_create_v1", X.mgr, ", $3::jsonb", [JSON.stringify({ asset_id: a.id, title: "Synthetic same fault", idempotency_key: k })])));
    expect(same.every((o) => o.ok), JSON.stringify(same)).toBe(true); expect(new Set(same.map((o) => o.ok.id)).size).toBe(1);
  });

  it("the daily sweep run four times at once queues one reminder per contract", async () => {
    const dayIn = (d: number) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
    await w.j(w.first, "itm_contract_save_v1", X.mgr, ", $3::jsonb", [JSON.stringify({ campus_id: w.campus, kind: "amc", provider_name: "Synthetic Care Ltd", starts_on: dayIn(-300), ends_on: dayIn(10) })]);
    const before = (await w.first.q<{ n: number }>(`select count(*)::int n from public.in_app_notifications where title like 'An IT contract%'`))[0]!.n;
    const out = await Promise.all(w.conns.slice(0, 4).map((c) => c.q<{ r: Any }>(`select public.itm_sweep_v1($1) r`, [TA]).then((r) => r[0]!.r)));
    const queued = out.reduce((s, r) => s + r.reminders_queued, 0);
    expect(queued).toBeGreaterThan(0);
    const after = (await w.first.q<{ n: number }>(`select count(*)::int n from public.in_app_notifications where title like 'An IT contract%'`))[0]!.n;
    expect(after - before).toBe(queued);
    const again = await w.first.q<{ r: Any }>(`select public.itm_sweep_v1($1) r`, [TA]); expect(again[0]!.r.reminders_queued).toBe(0);
  });
});
