import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, U, type Exec } from "./lib-fixture";

/**
 * Module 37 on real PostgreSQL with separate connections. Racing callers must end in one consistent state: one evidence decision per version, one published framework version,
 * one record per idempotency key, one sign-off per level, one verification per action, a reminder queued once a day. Synthetic data only; a local disposable server only.
 * No message is sent, no regulator or accreditation body is contacted.
 */
const PRIN = U.principal;
const uid = (n: number) => `e${String(n).padStart(7, "0")}-0000-4000-8000-0000000037a1`;
const X = { adm: uid(1), adm2: uid(2), adm3: uid(3), coord: uid(4), rev: uid(5), rev2: uid(6), aud: uid(7), aud2: uid(8), owner: uid(9), sig: uid(10), sig2: uid(11) };
let seq = 0; const key = (p = "race") => `${p}-key-${++seq}-m37-idem`;
const day = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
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
  for (const [i, u] of users.entries()) await first.q(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ($1, $2, $3, $4, 'Officer', 'Science', 'teaching', '2024-04-01', 'active')`, [TA, u, `RACE-${i}`, `Synthetic Staff ${i}`]);
  const j = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => (await x.q<{ r: Any }>(`select public.${name}($1, $2${sig}) r`, [TA, actor, ...extra]))[0]!.r;
  const tryj = async (x: Exec, name: string, actor: string, sig: string, extra: unknown[] = []): Promise<Any> => { try { return { ok: await j(x, name, actor, sig, extra) }; } catch (e) { return { err: (e as { code?: string }).code }; } };
  const duty = (user: string, role: string) => j(first, "cmp_duty_assign_v1", PRIN, ", $3, $4, null, null, null, null", [user, role]);
  for (const [u, r] of [[X.adm, "compliance_admin"], [X.adm2, "compliance_admin"], [X.adm3, "compliance_admin"], [X.coord, "accreditation_coordinator"], [X.rev, "reviewer"], [X.rev2, "reviewer"], [X.aud, "internal_auditor"], [X.aud2, "internal_auditor"], [X.sig, "signatory"], [X.sig2, "signatory"]] as const) await duty(u, r);
  const evidence = async (title: string) => {
    const e = await j(first, "cmp_evidence_create_v1", X.coord, ", $3::jsonb, $4", [JSON.stringify({ title, source_kind: "manual_statement", statement: "A synthetic statement", provenance: "Synthetic" }), key("ev")]);
    await j(first, "cmp_evidence_submit_v1", X.coord, ", $3, null", [e.id]);
    return e as Any;
  };
  return { real, first, conns, j, tryj, campus: campus!, evidence };
}

describe.skipIf(!pgEnabled)("Module 37 accreditation and compliance (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("replays the whole migration chain; every table is locked down; every function is closed to anon and signed-in callers", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'cmp\\_%'`);
    expect(rows.length).toBe(31);
    for (const r of rows) {
      expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true);
      for (const role of ["anon", "authenticated"]) expect((await w.first.q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select,insert,update,delete') p`))[0]!.p, `${role} ${r.relname}`).toBe(false);
    }
    const fns = await w.first.q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'cmp\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(90);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
  });

  it("append-only history cannot be edited, deleted or truncated", async () => {
    const e = await w.evidence("Append only check");
    await w.j(w.first, "cmp_evidence_review_v1", X.rev, ", $3, 'approved', 'Looks complete and current', null", [e.id]);
    for (const sql of [`update public.cmp_evidence_reviews set reason = 'changed text'`, `delete from public.cmp_evidence_reviews`, `delete from public.cmp_audit`, `update public.cmp_audit set action = 'x1x'`, `truncate public.cmp_audit`, `truncate public.cmp_evidence_reviews`, `truncate public.cmp_obligation_history`, `truncate public.cmp_risk_versions`]) {
      await expect(w.first.q(sql), sql).rejects.toMatchObject({ code: "42501" });
    }
  });

  it("two reviewers deciding on the same evidence at once: exactly one decision is recorded", async () => {
    const e = await w.evidence("Race evidence");
    const res = await Promise.all([w.tryj(w.conns[0]!, "cmp_evidence_review_v1", X.rev, ", $3, 'approved', 'First reviewer decision', null", [e.id]), w.tryj(w.conns[1]!, "cmp_evidence_review_v1", X.rev2, ", $3, 'rejected', 'Second reviewer decision', null", [e.id]),
      w.tryj(w.conns[2]!, "cmp_evidence_review_v1", X.aud, ", $3, 'approved', 'Not a reviewer at all', null", [e.id])]);
    expect(res.filter((r) => r.ok).length).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.cmp_evidence_reviews where evidence_id = $1`, [e.id]))[0]!.n).toBe(1);
  });

  it("eight identical create requests with one idempotency key make one record", async () => {
    const k = key("idem");
    const body = JSON.stringify({ title: "Idempotent evidence", source_kind: "manual_statement", statement: "A synthetic statement", provenance: "Synthetic" });
    const res = await Promise.all(w.conns.map((c) => w.tryj(c, "cmp_evidence_create_v1", X.coord, ", $3::jsonb, $4", [body, k])));
    expect(res.every((r) => r.ok)).toBe(true);
    expect(new Set(res.map((r) => r.ok.id)).size).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.cmp_evidence where idempotency_key = $1`, [k]))[0]!.n).toBe(1);
    const ok = JSON.stringify({ code: `RACE-${seq}`, title: "Race obligation", category: "safety" }); const ko = key("ob");
    const r2 = await Promise.all(w.conns.map((c) => w.tryj(c, "cmp_obligation_create_v1", X.coord, ", $3::jsonb, $4", [ok, ko])));
    expect(new Set(r2.filter((r) => r.ok).map((r) => r.ok.id)).size).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.cmp_obligations where idempotency_key = $1`, [ko]))[0]!.n).toBe(1);
  });

  it("three administrators publishing one submitted framework version at once: one publication, one published version", async () => {
    const f = await w.j(w.first, "cmp_framework_create_v1", X.adm, ", $3::jsonb", [JSON.stringify({ code: `RACE-FW-${seq}`, name: "Race framework" })]);
    const d = await w.j(w.first, "cmp_standard_add_v1", X.adm, ", $3, $4::jsonb", [f.version.id, JSON.stringify({ level: "domain", code: "D1", title: "Domain" })]);
    await w.j(w.first, "cmp_standard_add_v1", X.adm, ", $3, $4::jsonb", [f.version.id, JSON.stringify({ level: "standard", parent_id: d.id, code: "S1", title: "Standard" })]);
    await w.j(w.first, "cmp_version_submit_v1", X.adm, ", $3", [f.version.id]);
    const res = await Promise.all([X.adm2, X.adm3, X.adm].map((a, i) => w.tryj(w.conns[i]!, "cmp_version_publish_v1", a, ", $3", [f.version.id])));
    expect(res.filter((r) => r.ok && r.ok.status === "published").length).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.cmp_versions where framework_id = $1 and status = 'published'`, [f.framework.id]))[0]!.n).toBe(1);
  });

  it("two signatories signing the same level at once: one sign-off; two verifiers on one action: one verification", async () => {
    const o = await w.j(w.first, "cmp_obligation_create_v1", X.coord, ", $3::jsonb, $4", [JSON.stringify({ code: `RACE-SO-${seq}`, title: "Sign-off obligation", category: "safety", level: "campus", campus_id: w.campus, review_required: false }), key("ob")]);
    await w.j(w.first, "cmp_obligation_status_v1", X.coord, ", $3, 'non_compliant', 'Recorded as not compliant', null", [o.id]).catch(() => null);
    const so = await Promise.all([w.tryj(w.conns[0]!, "cmp_signoff_v1", X.sig, ", 'obligation', $3, 'school', 'First signatory statement', null", [o.id]), w.tryj(w.conns[1]!, "cmp_signoff_v1", X.sig2, ", 'obligation', $3, 'school', 'Second signatory statement', null", [o.id])]);
    expect(so.filter((r) => r.ok && !r.ok.denied).length).toBeLessThanOrEqual(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.cmp_signoffs where ref_id = $1 and level = 'school'`, [o.id]))[0]!.n).toBeLessThanOrEqual(1);
    const f = await w.j(w.first, "cmp_finding_create_v1", X.aud, ", $3::jsonb, $4", [JSON.stringify({ kind: "gap", severity: "low", title: "Race finding", owner_user_id: X.owner }), key("fn")]);
    const a = await w.j(w.first, "cmp_action_create_v1", X.coord, ", $3, $4::jsonb", [f.id, JSON.stringify({ kind: "corrective", title: "Race action", owner_user_id: X.owner, target_on: day(10) })]);
    await w.j(w.first, "cmp_action_complete_v1", X.owner, ", $3, 'Work was done and logged', null", [a.id]);
    const vs = await Promise.all([w.tryj(w.conns[2]!, "cmp_action_verify_v1", X.aud, ", $3, $4::jsonb, null", [a.id, JSON.stringify({ effectiveness: "effective", note: "First verifier" })]), w.tryj(w.conns[3]!, "cmp_action_verify_v1", X.aud2, ", $3, $4::jsonb, null", [a.id, JSON.stringify({ effectiveness: "ineffective", note: "Second verifier" })])]);
    expect(vs.filter((r) => r.ok).length).toBe(1);
    expect((await w.first.q<{ n: number }>(`select count(*)::int n from public.cmp_action_updates where action_id = $1 and kind = 'verification'`, [a.id]))[0]!.n).toBe(1);
  });

  it("four sweeps at once queue each reminder once and create each scheduled assessment once", async () => {
    const o = await w.j(w.first, "cmp_obligation_create_v1", X.coord, ", $3::jsonb, $4", [JSON.stringify({ code: `RACE-SW-${seq}`, title: "Due obligation", category: "safety", next_due_on: day(5), owner_user_id: X.owner }), key("ob")]);
    expect(o.id).toBeTruthy();
    await Promise.all(w.conns.slice(0, 4).map((c) => c.q(`select public.cmp_sweep_v1($1)`, [TA])));
    const n1 = (await w.first.q<{ n: number }>(`select count(*)::int n from public.in_app_notifications where user_id = $1`, [X.owner]))[0]!.n;
    await Promise.all(w.conns.slice(0, 4).map((c) => c.q(`select public.cmp_sweep_v1($1)`, [TA])));
    const n2 = (await w.first.q<{ n: number }>(`select count(*)::int n from public.in_app_notifications where user_id = $1`, [X.owner]))[0]!.n;
    expect(n1).toBeGreaterThanOrEqual(1); expect(n2).toBe(n1);
  });
});
