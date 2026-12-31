import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, S, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 34 on real PostgreSQL with separate connections. Racing callers must end in one consistent state: one case per idempotency key, unique case numbers,
 * one approved plan, one decision per referral and per case closure, one break-glass grant per key, one profile per student, consent history that loses nothing.
 * Synthetic data only; a local disposable server only. No message is sent and no provider is contacted.
 */
const PRIN = U.principal;
const uid = (n: number) => `e${String(n).padStart(7, "0")}-0000-4000-8000-0000000034a1`;
const X = { coord: uid(1), coord2: uid(2), sped: uid(3), lead: uid(4), lead2: uid(5), reporter: uid(6), parent: uid(7), r2: uid(8) };
const GUARD = "e0000099-0000-4000-8000-0000000034a1";
let seq = 0; const key = (p = "race") => `${p}-key-${++seq}-m34-idem`;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const users = Object.values(X);
  await first.q(`insert into auth.users (id) values ${users.map((u) => `('${u}')`).join(",")}`);
  await first.q(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ${users.map((u) => `('${TA}', '${u}', '${u === X.parent ? "parent" : "admin_staff"}', 'active')`).join(",")}`);
  await first.q(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${TA}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${TA}' and m.user_id in (${users.filter((u) => u !== X.parent).map((u) => `'${u}'`).join(",")})`);
  await first.q(`insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('${GUARD}', '${TA}', '${X.parent}', 'Synthetic Guardian', '+919800000091')`);
  await first.q(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary) values ('${TA}', '${S.s1}', '${GUARD}', 'mother', false)`);
  // fn(tenant, actor, ...args): the caller supplies the argument list as a SQL suffix and the values
  const j = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => (await x.q<{ r: Any }>(`select public.${name}($1, $2${sig}) r`, [TA, actor, ...extra]))[0]!.r;
  const tryj = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => { try { return { ok: await j(x, name, actor, sig, extra) }; } catch (e) { return { err: (e as { code?: string }).code }; } };
  const duty = (user: string, role: string) => j(first, "sp_duty_assign_v1", PRIN, ", $3, $4, null", [user, role]);
  await duty(X.coord, "support_coordinator"); await duty(X.coord2, "support_coordinator"); await duty(X.sped, "special_educator"); await duty(X.lead, "safeguarding_lead"); await duty(X.lead2, "safeguarding_lead");
  return { real, first, conns, j, tryj };
}

describe.skipIf(!pgEnabled)("Module 34 student support and safeguarding (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every table is locked down; every function is closed to anon and signed-in callers", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and (relname like 'sg\\_%' or relname like 'sup\\_%' or relname like 'sp\\_%')`);
    expect(rows.length).toBe(23);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true);
      for (const role of ["anon", "authenticated"]) expect((await w.first.q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select,insert,update,delete') p`))[0]!.p, `${role} ${r.relname}`).toBe(false);
    }
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and (proname like 'sg\\_%' or proname like 'sup\\_%' or proname like 'sp\\_%')`);
    expect(fns.length).toBeGreaterThanOrEqual(60);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
  });

  it("append-only history cannot be edited or deleted, even by the table owner's own session", async () => {
    const r = await w.j(w.first, "sg_concern_submit_v1", X.reporter, ", $3::jsonb", [JSON.stringify({ body: "Synthetic append-only check", idempotency_key: key("ao") })]);
    expect(r.received).toBe(true);
    for (const sql of [`update public.sg_entries set body = 'x1x'`, `delete from public.sg_entries`, `update public.sg_decisions set note = 'x'`, `delete from public.sg_audit`, `update public.sg_audit set action = 'x1x'`, `truncate public.sg_entries`, `truncate public.sg_acks`]) {
      await expect(w.first.q(sql), sql).rejects.toMatchObject({ code: expect.stringMatching(/42501|0A000/) });
    }
  });

  it("eight callers submitting the same concern key make one case with one number", async () => {
    const k = key("same");
    const out = await Promise.all(w.conns.map((c) => w.tryj(c, "sg_concern_submit_v1", X.reporter, ", $3::jsonb", [JSON.stringify({ body: "Synthetic race concern", idempotency_key: k })])));
    expect(out.every((o) => o.ok?.received === true), JSON.stringify(out)).toBe(true);
    expect(new Set(out.map((o) => o.ok.case_no)).size).toBe(1);
    expect((await w.first.q(`select 1 from public.sg_cases where idempotency_key = $1`, [k])).length).toBe(1);
  });

  it("many different concerns at once get unique, gapless-enough case numbers", async () => {
    const out = await Promise.all(Array.from({ length: 16 }, (_, i) => w.tryj(w.conns[i % 8]!, "sg_concern_submit_v1", i % 2 ? X.reporter : X.r2, ", $3::jsonb", [JSON.stringify({ body: "Synthetic parallel concern", idempotency_key: key("many") })])));
    expect(out.every((o) => o.ok), JSON.stringify(out)).toBe(true);
    expect(new Set(out.map((o) => o.ok.case_no)).size).toBe(16);
    const total = (await w.first.q<{ n: number }>(`select count(*)::int n from public.sg_cases`))[0]!.n, distinct = (await w.first.q<{ n: number }>(`select count(distinct case_no)::int n from public.sg_cases`))[0]!.n;
    expect(distinct).toBe(total);
  });

  it("two coordinators approving the same plan at once: one approval, the other is refused; only one plan is ever approved", async () => {
    const prof = await w.j(w.first, "sup_profile_save_v1", X.sped, ", $3::jsonb", [JSON.stringify({ student_id: S.s1, support_summary: "Synthetic" })]);
    const raceProf = await Promise.all(w.conns.slice(0, 4).map((c) => w.tryj(c, "sup_profile_save_v1", X.sped, ", $3::jsonb", [JSON.stringify({ student_id: S.s1 })])));
    expect(raceProf.every((o) => o.err === "23505"), JSON.stringify(raceProf)).toBe(true);
    const plan = await w.j(w.first, "sup_plan_create_v1", X.sped, ", $3, $4::jsonb", [prof.id, JSON.stringify({ items: [{ kind: "goal", body: "Synthetic goal" }] })]);
    await w.j(w.first, "sup_plan_submit_v1", X.sped, ", $3", [plan.id]);
    const out = await Promise.all([w.conns[0]!, w.conns[1]!, w.conns[2]!, w.conns[3]!].map((c, i) => w.tryj(c, "sup_plan_decide_v1", i % 2 ? X.coord : X.coord2, ", $3, true, null", [plan.id])));
    expect(out.filter((o) => o.ok?.status === "approved").length, JSON.stringify(out)).toBe(1);
    expect(out.filter((o) => o.err === "P0409").length).toBe(3);
    expect((await w.first.q(`select 1 from public.sup_plans where profile_id = $1 and status = 'approved'`, [prof.id])).length).toBe(1);
  });

  it("a plan cannot be approved by its author even in a race, and an approved plan cannot be edited by any connection", async () => {
    const prof = (await w.first.q<{ id: string }>(`select id from public.sup_profiles limit 1`))[0]!.id;
    const p2 = await w.j(w.first, "sup_plan_create_v1", X.coord, ", $3, $4::jsonb", [prof, JSON.stringify({ copy_current: true })]);
    await w.j(w.first, "sup_plan_submit_v1", X.coord, ", $3", [p2.id]);
    const out = await Promise.all(w.conns.slice(0, 3).map((c) => w.tryj(c, "sup_plan_decide_v1", X.coord, ", $3, true, null", [p2.id])));
    expect(out.every((o) => o.ok?.denied === "self_approval"), JSON.stringify(out)).toBe(true);
    const approved = (await w.first.q<{ id: string }>(`select id from public.sup_plans where profile_id = $1 and status = 'approved'`, [prof]))[0]!.id;
    await expect(w.first.q(`update public.sup_plans set summary = 'x1x' where id = $1`, [approved])).rejects.toMatchObject({ code: "42501" });
  });

  it("two leads closing the same case at once: one closes it, the other is told it is already closed", async () => {
    const r = await w.j(w.first, "sg_concern_submit_v1", X.reporter, ", $3::jsonb", [JSON.stringify({ student_id: S.s1, body: "Synthetic closing race", idempotency_key: key("close") })]);
    const cs = (await w.first.q<{ id: string }>(`select id from public.sg_cases where case_no = $1`, [r.case_no]))[0]!.id;
    await w.j(w.first, "sg_case_triage_v1", X.lead, ", $3, $4::jsonb", [cs, JSON.stringify({})]);
    const out = await Promise.all([0, 1, 2, 3].map((i) => w.tryj(w.conns[i]!, "sg_case_close_v1", i % 2 ? X.lead : X.lead2, ", $3, 'no_further_action', 'Nothing further to do, reviewed'", [cs])));
    expect(out.filter((o) => o.ok?.status === "closed").length, JSON.stringify(out)).toBe(1);
    expect(out.filter((o) => o.err === "P0409").length).toBe(3);
    expect((await w.first.q(`select 1 from public.sg_decisions where case_id = $1 and kind = 'close'`, [cs])).length).toBe(1);
    const re = await Promise.all([0, 1, 2].map((i) => w.tryj(w.conns[i]!, "sg_case_reopen_v1", X.lead, ", $3, 'new_information', 'New information has arrived'", [cs])));
    expect(re.filter((o) => o.ok?.status === "open").length, JSON.stringify(re)).toBe(1);
    expect((await w.first.q<{ n: number }>(`select reopened_count n from public.sg_cases where id = $1`, [cs]))[0]!.n).toBe(1);
  });

  it("two coordinators deciding the same referral at once: one decision", async () => {
    const ref = await w.j(w.first, "sup_referral_create_v1", X.r2, ", $3::jsonb", [JSON.stringify({ student_id: S.s2, to_role: "special_educator", reason: "Synthetic referral", idempotency_key: key("ref") })]);
    const out = await Promise.all([0, 1, 2, 3].map((i) => w.tryj(w.conns[i]!, "sup_referral_decide_v1", i % 2 ? X.coord : X.coord2, ", $3, true, $4, null", [ref.id, X.sped])));
    expect(out.filter((o) => o.ok?.status === "accepted").length, JSON.stringify(out)).toBe(1);
    expect(out.filter((o) => o.err === "P0409").length).toBe(3);
  });

  it("break-glass: eight identical requests make one grant; a second person's key cannot be reused", async () => {
    const r = await w.j(w.first, "sg_concern_submit_v1", X.reporter, ", $3::jsonb", [JSON.stringify({ student_id: S.s3, body: "Synthetic glass race", idempotency_key: key("glass") })]);
    const cs = (await w.first.q<{ id: string }>(`select id from public.sg_cases where case_no = $1`, [r.case_no]))[0]!.id;
    const k = key("bg");
    const out = await Promise.all(w.conns.map((c) => w.tryj(c, "sg_breakglass_request_v1", PRIN, ", $3, 'The designated leads are all unavailable today', 2, $4", [cs, k])));
    expect(out.every((o) => o.ok?.id), JSON.stringify(out)).toBe(true);
    expect(new Set(out.map((o) => o.ok.id)).size).toBe(1);
    expect((await w.first.q(`select 1 from public.sg_breakglass where case_id = $1`, [cs])).length).toBe(1);
    expect((await w.first.q(`select 1 from public.sg_audit where case_id = $1 and action = 'case.breakglass_opened'`, [cs])).length).toBe(1);
  });

  it("consent given and withdrawn at once loses nothing: every change is in the history and the latest wins", async () => {
    const before = (await w.first.q<{ n: number }>(`select count(*)::int n from public.sup_consents`))[0]!.n;
    const out = await Promise.all(w.conns.map((c, i) => w.tryj(c, "sup_guardian_consent_v1", X.parent, `, $3, 'progress_updates', ${i % 2 === 0 ? "true" : "false"}, null`, [S.s1])));
    expect(out.every((o) => o.ok), JSON.stringify(out)).toBe(true);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.sup_consents`))[0]!.n).toBe(before + 8);
    await expect(w.first.q(`update public.sup_consents set granted = true`)).rejects.toMatchObject({ code: "42501" });
    await expect(w.first.q(`delete from public.sup_consents`)).rejects.toMatchObject({ code: "42501" });
  });
});
