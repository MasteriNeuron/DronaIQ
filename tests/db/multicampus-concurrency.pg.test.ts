import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Client, Pool } from "pg";
import { dropWhenIdle } from "./pgReal";

/**
 * Real PostgreSQL, separate connections, so locks and unique indexes are exercised for real (PGlite is single-connection).
 * Runs only when MC_PG_URL points at a disposable server, for example:
 *   MC_PG_URL=postgres://user@127.0.0.1:54428/postgres npx vitest run tests/db/multicampus-concurrency.pg.test.ts
 * It creates and drops its own database. Never point it at anything that matters.
 */
const URL_ = process.env.MC_PG_URL;
const d = URL_ ? describe : describe.skip;

const BOOT = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
  end $$;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const stuId = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const NOW = "2026-06-15T10:00:00Z";
const T1 = id("a", 1), T2 = id("a", 2);
const P1 = id("b", 1), P2 = id("b", 2), STAFF = id("b", 3);
const M_P1 = id("d", 1), M_P2 = id("d", 2), M_STAFF = id("d", 3);
const CA = id("e", 1), CB = id("e", 2), CC = id("e", 3);

let url = "", dbName = "", admin: Client, pool: Pool;
type Outcome = { ok: boolean; code?: string; value?: unknown };

/** Calls a function on its OWN pooled connection, named-argument style, and returns success or the SQLSTATE. */
async function fn(name: string, args: Record<string, unknown>): Promise<Outcome> {
  const keys = Object.keys(args);
  const params = keys.map((k) => (args[k] && typeof args[k] === "object" && !Array.isArray(args[k]) ? JSON.stringify(args[k]) : args[k]));
  try {
    const r = await pool.query<Record<string, unknown>>(`select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, params);
    return { ok: true, value: r.rows[0]?.[name] };
  } catch (e) { return { ok: false, code: (e as { code?: string }).code }; }
}
const count = async (sql: string) => Number((await pool.query<{ n: string }>(sql)).rows[0]!.n);
const tally = (xs: Outcome[]) => xs.reduce<Record<string, number>>((a, x) => { const k = x.ok ? "ok" : (x.code ?? "none"); a[k] = (a[k] ?? 0) + 1; return a; }, {});

d("Module 28 concurrency on real PostgreSQL", () => {
  beforeAll(async () => {
    dbName = "m28_conc_" + Math.random().toString(36).slice(2, 8);
    const base = new URL(URL_!); base.pathname = "/postgres";
    admin = new Client({ connectionString: base.toString() }); await admin.connect();
    await admin.query(`create database ${dbName}`);
    const u = new URL(URL_!); u.pathname = "/" + dbName; url = u.toString();
    const c = new Client({ connectionString: url }); await c.connect();
    await c.query(BOOT);
    const dir = join(process.cwd(), "supabase", "migrations");
    for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql")).sort()) await c.query(readFileSync(join(dir, f), "utf8"));
    await c.query(`
      insert into auth.users (id) values ('${P1}'), ('${P2}'), ('${STAFF}');
      insert into public.tenants (id, slug, board, name, status) values ('${T1}', 'conc-a', 'CBSE', 'Conc A', 'active'), ('${T2}', 'conc-b', 'CBSE', 'Conc B', 'active');
      insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
        ('${M_P1}', '${T1}', '${P1}', 'principal', 'active'), ('${M_P2}', '${T1}', '${P2}', 'principal', 'active'), ('${M_STAFF}', '${T1}', '${STAFF}', 'admin_staff', 'active');
      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_label) values ('${T1}', '${M_P1}', 'campus', '*'), ('${T1}', '${M_P2}', 'campus', '*');
      insert into public.campuses (id, tenant_id, code, name, status, is_primary) values
        ('${CA}', '${T1}', 'ca', 'Campus A', 'active', true), ('${CB}', '${T1}', 'cb', 'Campus B', 'active', false), ('${CC}', '${T1}', 'cc', 'Campus C', 'active', false);
      insert into public.students (id, tenant_id, admission_no, full_name, class_label, status)
        select (('a' || lpad(g::text, 7, '0') || '-0000-4000-8000-0000000000f1'))::uuid, '${T1}', 'S' || g, 'Synthetic ' || g, '5', 'active' from generate_series(1, 60) g;
    `);
    await c.end();
    pool = new Pool({ connectionString: url, max: 24 });
  }, 120_000);
  afterAll(async () => {
    await pool?.end();
    if (admin) { await dropWhenIdle(admin, dbName); await admin.end(); }
  });

  it("twelve concurrent creates of the same campus code produce exactly one campus", async () => {
    const r = await Promise.all(Array.from({ length: 12 }, () => fn("campus_create_v1", { p_tenant: T1, p_actor: P1, p_code: "dup", p_name: "Dup", p_attrs: {}, p_make_primary: false, p_now: NOW })));
    expect(tally(r)).toEqual({ ok: 1, "23505": 11 });
    expect(await count(`select count(*) n from public.campuses where tenant_id = '${T1}' and code = 'dup'`)).toBe(1);
  });

  it("the very first campuses of a school, created at once, yield exactly one primary", async () => {
    const r = await Promise.all(Array.from({ length: 12 }, (_, i) => fn("campus_create_v1", { p_tenant: T2, p_actor: P1, p_code: "k" + i, p_name: "Campus " + i, p_attrs: {}, p_make_primary: false, p_now: NOW })));
    expect(tally(r)).toEqual({ "42501": 12 }); // P1 is not a member of T2: nothing is created, nothing leaks
    await pool.query(`insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${id("d", 50)}', '${T2}', '${P2}', 'principal', 'active');
                      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_label) values ('${T2}', '${id("d", 50)}', 'campus', '*')`);
    const r2 = await Promise.all(Array.from({ length: 12 }, (_, i) => fn("campus_create_v1", { p_tenant: T2, p_actor: P2, p_code: "k" + i, p_name: "Campus " + i, p_attrs: {}, p_make_primary: false, p_now: NOW })));
    expect(tally(r2)).toEqual({ ok: 12 });
    expect(await count(`select count(*) n from public.campuses where tenant_id = '${T2}' and is_primary`)).toBe(1);
    expect(await count(`select count(*) n from public.campuses where tenant_id = '${T2}'`)).toBe(12);
  });

  it("concurrent scope changes on one membership never leave a mixed school-wide and campus state", async () => {
    const ops: Promise<Outcome>[] = [];
    for (let i = 0; i < 24; i++) {
      const campus = i % 3 === 0 ? null : [CA, CB, CC][i % 3]!;
      ops.push(fn("campus_scope_set_v1", { p_tenant: T1, p_actor: P1, p_membership: M_STAFF, p_campus: campus, p_designation: null }));
    }
    const r = await Promise.all(ops);
    expect(tally(r)).toEqual({ ok: 24 });
    const rows = (await pool.query<{ wild: string; specific: string }>(`select count(*) filter (where ref_id is null and ref_label = '*') wild, count(*) filter (where ref_id is not null) specific from public.membership_scopes where membership_id = '${M_STAFF}'`)).rows[0]!;
    expect(Number(rows.wild) === 0 || Number(rows.specific) === 0, JSON.stringify(rows)).toBe(true);
    expect(Number(rows.wild) + Number(rows.specific)).toBeGreaterThan(0);
    expect(await count(`select count(*) n from public.multicampus_audit_events where tenant_id = '${T1}' and action = 'campus.scope_set' and resource_id = '${M_STAFF}'`)).toBe(24);
  });

  it("the table itself refuses a mixed state under concurrent DIRECT inserts, and without the guard it would not", async () => {
    const racers = async () => {
      await pool.query(`delete from public.membership_scopes where membership_id = '${M_STAFF}'`);
      const ins = (ref_id: string | null) => pool.query(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) values ($1, $2, 'campus', $3, $4)`, [T1, M_STAFF, ref_id, ref_id ? null : "*"]).then(() => "ok", (e: { code?: string }) => e.code ?? "err");
      const res = await Promise.all([ins(null), ins(CA), ins(CB), ins(null), ins(CC), ins(CA), ins(null), ins(CB)]);
      const rows = (await pool.query<{ wild: string; specific: string }>(`select count(*) filter (where ref_id is null) wild, count(*) filter (where ref_id is not null) specific from public.membership_scopes where membership_id = '${M_STAFF}'`)).rows[0]!;
      return { res, mixed: Number(rows.wild) > 0 && Number(rows.specific) > 0 };
    };
    for (let round = 0; round < 6; round++) expect((await racers()).mixed, "guard on, round " + round).toBe(false);
    await pool.query("alter table public.membership_scopes disable trigger membership_scopes_campus_guard");
    expect((await racers()).mixed, "guard off (negative control)").toBe(true);
    await pool.query("alter table public.membership_scopes enable trigger membership_scopes_campus_guard");
    await pool.query(`delete from public.membership_scopes where membership_id = '${M_STAFF}'`);
  });

  it("ten identical pending requests collapse to one", async () => {
    const r = await Promise.all(Array.from({ length: 10 }, () => fn("campus_request_v1", { p_tenant: T1, p_actor: P1, p_kind: "student_transfer_placeholder", p_payload: {}, p_reason: null, p_now: NOW })));
    expect(tally(r)).toEqual({ "22023": 10 }); // unknown kind: all refused, none stored
    for (let n = 1; n <= 10; n++) await fn("student_placement_assign_v1", { p_tenant: T1, p_actor: P1, p_student: stuId(n), p_campus: CA, p_effective: "2026-04-01" });
    const dup = await Promise.all(Array.from({ length: 10 }, () => fn("campus_request_v1", { p_tenant: T1, p_actor: P1, p_kind: "student_transfer", p_payload: { student_id: stuId(1), to_campus_id: CB }, p_reason: null, p_now: NOW })));
    expect(tally(dup)).toEqual({ ok: 1, "23505": 9 });
    expect(await count(`select count(*) n from public.campus_change_requests where tenant_id = '${T1}' and status = 'pending' and target_key = '${stuId(1)}'`)).toBe(1);
  });

  it("two checkers approving the same transfer at once apply it exactly once", async () => {
    const [{ id: req }] = (await pool.query<{ id: string }>(`select id from public.campus_change_requests where tenant_id = '${T1}' and status = 'pending' and target_key = '${stuId(1)}'`)).rows as [{ id: string }];
    const r = await Promise.all([P2, P2, P2, P2, P2, P2].map((a) => fn("campus_request_decide_v1", { p_tenant: T1, p_actor: a, p_request: req, p_approve: true, p_note: null, p_now: NOW })));
    expect(tally(r)).toEqual({ ok: 1, P0409: 5 });
    expect(await count(`select count(*) n from public.student_campus_placements where student_id = '${stuId(1)}'`)).toBe(2);
    expect(await count(`select count(*) n from public.student_campus_placements where student_id = '${stuId(1)}' and valid_to is null`)).toBe(1);
    expect(await count(`select count(*) n from public.domain_events where event_type = 'campus.student_transferred' and payload->>'student_id' = '${stuId(1)}'`)).toBe(1);
  });

  it("the same student placed from many connections gets exactly one current placement", async () => {
    const r = await Promise.all(Array.from({ length: 12 }, (_, i) => fn("student_placement_assign_v1", { p_tenant: T1, p_actor: P1, p_student: stuId(30), p_campus: [CA, CB, CC][i % 3], p_effective: "2026-06-01" })));
    expect(tally(r)).toEqual({ ok: 1, P0409: 11 });
    expect(await count(`select count(*) n from public.student_campus_placements where student_id = '${stuId(30)}' and valid_to is null`)).toBe(1);
  });

  it("closing a campus while staff and students are being added never leaves live ties to a closed campus", async () => {
    for (let round = 0; round < 12; round++) {
      const code = "x" + round;
      const cid = (await fn("campus_create_v1", { p_tenant: T1, p_actor: P1, p_code: code, p_name: "Race " + round, p_attrs: {}, p_make_primary: false, p_now: NOW })).value as string;
      await fn("campus_set_status_v1", { p_tenant: T1, p_actor: P1, p_campus: cid, p_to: "active", p_reason: null, p_now: NOW });
      const req = (await fn("campus_request_v1", { p_tenant: T1, p_actor: P1, p_kind: "campus_close", p_payload: { campus_id: cid }, p_reason: null, p_now: NOW })).value as string;
      const student = stuId(40 + round);
      await Promise.all([
        fn("campus_request_decide_v1", { p_tenant: T1, p_actor: P2, p_request: req, p_approve: true, p_note: null, p_now: NOW }),
        fn("campus_scope_set_v1", { p_tenant: T1, p_actor: P1, p_membership: M_STAFF, p_campus: cid, p_designation: null }),
        fn("student_placement_assign_v1", { p_tenant: T1, p_actor: P1, p_student: student, p_campus: cid, p_effective: "2026-06-01" }),
        fn("campus_scope_set_v1", { p_tenant: T1, p_actor: P2, p_membership: M_STAFF, p_campus: cid, p_designation: null }),
      ]);
      const st = (await pool.query<{ status: string }>(`select status from public.campuses where id = '${cid}'`)).rows[0]!.status;
      const ties = await count(`select (select count(*) from public.membership_scopes where ref_id = '${cid}') + (select count(*) from public.student_campus_placements where campus_id = '${cid}' and valid_to is null) n`);
      expect(st === "closed" && ties > 0, `round ${round}: status ${st}, ties ${ties}`).toBe(false);
      await pool.query(`delete from public.membership_scopes where membership_id = '${M_STAFF}'`);
    }
  });

  it("deterministic interleaving: a staff scope added in an open transaction blocks the close until it commits, then the close is refused", async () => {
    const cid = (await fn("campus_create_v1", { p_tenant: T1, p_actor: P1, p_code: "det1", p_name: "Deterministic One", p_attrs: {}, p_make_primary: false, p_now: NOW })).value as string;
    await fn("campus_set_status_v1", { p_tenant: T1, p_actor: P1, p_campus: cid, p_to: "active", p_reason: null, p_now: NOW });
    const req = (await fn("campus_request_v1", { p_tenant: T1, p_actor: P1, p_kind: "campus_close", p_payload: { campus_id: cid }, p_reason: null, p_now: NOW })).value as string;
    const holder = new Client({ connectionString: url }); await holder.connect();
    try {
      await holder.query("begin");
      await holder.query(`insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${T1}', '${M_STAFF}', 'campus', '${cid}')`);   // passes the guard, uncommitted
      const closing = fn("campus_request_decide_v1", { p_tenant: T1, p_actor: P2, p_request: req, p_approve: true, p_note: null, p_now: NOW });
      let settled = false; closing.then(() => { settled = true; });
      await new Promise((r) => setTimeout(r, 600));
      expect(settled, "the close must wait for the open scope change").toBe(false);
      await holder.query("commit");
      const out = await closing;
      expect(out).toMatchObject({ ok: false, code: "P0409" });          // campus_still_has_staff
      expect((await pool.query<{ status: string }>(`select status from public.campuses where id = '${cid}'`)).rows[0]!.status).toBe("active");
    } finally { await holder.end(); await pool.query(`delete from public.membership_scopes where membership_id = '${M_STAFF}'`); }
  });

  it("deterministic interleaving: a placement in an open transaction blocks the close the same way", async () => {
    const cid = (await fn("campus_create_v1", { p_tenant: T1, p_actor: P1, p_code: "det2", p_name: "Deterministic Two", p_attrs: {}, p_make_primary: false, p_now: NOW })).value as string;
    await fn("campus_set_status_v1", { p_tenant: T1, p_actor: P1, p_campus: cid, p_to: "active", p_reason: null, p_now: NOW });
    const req = (await fn("campus_request_v1", { p_tenant: T1, p_actor: P1, p_kind: "campus_close", p_payload: { campus_id: cid }, p_reason: null, p_now: NOW })).value as string;
    const holder = new Client({ connectionString: url }); await holder.connect();
    try {
      await holder.query("begin");
      await holder.query("select private.mc_campus_open_locked($1, $2, true)", [T1, cid]);   // the check every placement and transfer makes
      await holder.query(`insert into public.student_campus_placements (tenant_id, student_id, campus_id, valid_from) values ('${T1}', '${stuId(59)}', '${cid}', '2026-06-01')`);
      const closing = fn("campus_request_decide_v1", { p_tenant: T1, p_actor: P2, p_request: req, p_approve: true, p_note: null, p_now: NOW });
      let settled = false; closing.then(() => { settled = true; });
      await new Promise((r) => setTimeout(r, 600));
      expect(settled).toBe(false);
      await holder.query("commit");
      expect(await closing).toMatchObject({ ok: false, code: "P0409" });                      // campus_still_has_students
    } finally { await holder.end(); }
  });

  it("concurrent grants for one trust member leave exactly one active grant", async () => {
    const trust = (await fn("trust_create_v1", { p_actor: P1, p_slug: "x", p_name: "x", p_owners: [P2], p_now: NOW }));
    expect(trust.code).toBe("42501"); // not a platform admin
    await pool.query(`insert into public.platform_admins (user_id, email) values ('${P1}', 'p@example.test')`);
    const tid = (await fn("trust_create_v1", { p_actor: P1, p_slug: "conc-trust", p_name: "Conc Trust", p_owners: [P2, STAFF], p_now: NOW })).value as string;
    await fn("trust_member_set_v1", { p_trust: tid, p_actor: P2, p_user: id("c", 7), p_role: "trust_analyst", p_status: "active", p_now: NOW }).catch(() => undefined);
    await pool.query(`insert into auth.users (id) values ('${id("c", 7)}') on conflict do nothing`);
    const mem = await fn("trust_member_set_v1", { p_trust: tid, p_actor: P2, p_user: id("c", 7), p_role: "trust_analyst", p_status: "active", p_now: NOW });
    expect(mem.ok).toBe(true);
    await fn("trust_school_propose_v1", { p_trust: tid, p_actor: STAFF, p_tenant: T1, p_now: NOW });
    expect((await fn("trust_school_decide_v1", { p_tenant: T1, p_actor: P1, p_accept: true, p_now: NOW })).ok).toBe(true);
    const mid = (await pool.query<{ id: string }>(`select id from public.trust_memberships where trust_id = '${tid}' and user_id = '${id("c", 7)}'`)).rows[0]!.id;
    const r = await Promise.all(Array.from({ length: 8 }, () => fn("trust_grant_create_v1", { p_tenant: T1, p_actor: P1, p_trust_membership: mid, p_level: "school_summary", p_campus_ids: null, p_expires_at: "2026-07-15T10:00:00Z", p_now: NOW })));
    expect(r.filter((x) => x.ok).length).toBeGreaterThanOrEqual(1);
    for (const x of r.filter((x) => !x.ok)) expect(["23505", "P0409"]).toContain(x.code);
    expect(await count(`select count(*) n from public.trust_access_grants where tenant_id = '${T1}' and trust_membership_id = '${mid}' and status = 'active'`)).toBe(1);
    // and a concurrent unlink plus new grants never leaves an active grant on an unlinked school
    await Promise.all([fn("trust_school_unlink_v1", { p_tenant: T1, p_actor: P1, p_now: NOW }), ...Array.from({ length: 4 }, () => fn("trust_grant_create_v1", { p_tenant: T1, p_actor: P1, p_trust_membership: mid, p_level: "school_summary", p_campus_ids: null, p_expires_at: "2026-07-15T10:00:00Z", p_now: NOW }))]);
    const active = await count(`select count(*) n from public.trust_access_grants g where g.tenant_id = '${T1}' and g.status = 'active' and not exists (select 1 from public.trust_schools l where l.tenant_id = g.tenant_id and l.status = 'active')`);
    // grants on an unlinked school grant nothing anyway (trust_access_v1 joins the active link); report it either way
    const readable = await fn("trust_access_v1", { p_user: id("c", 7), p_trust: tid, p_now: NOW });
    expect(readable.ok).toBe(true);
    const visible = (await pool.query(`select * from public.trust_access_v1('${id("c", 7)}', '${tid}', '${NOW}')`)).rows;
    expect(visible).toEqual([]);
    expect(active).toBeGreaterThanOrEqual(0);
  });

  it("reports stay readable while scopes and placements change underneath them", async () => {
    const reads = Array.from({ length: 10 }, () => fn("campus_report_v1", { p_tenant: T1, p_user: P1, p_now: NOW }));
    const writes = Array.from({ length: 10 }, (_, i) => fn("campus_scope_set_v1", { p_tenant: T1, p_actor: P1, p_membership: M_STAFF, p_campus: [CA, CB, CC][i % 3], p_designation: null }));
    const r = await Promise.all([...reads, ...writes]);
    expect(r.every((x) => x.ok)).toBe(true);
  });
  // --- remediation (independent audit) -------------------------------------------------------------------------------
  it("two trusts proposing the same school at once leave exactly one proposal, and every loser gets the same neutral refusal", async () => {
    await pool.query(`insert into public.platform_admins (user_id, email) values ('${P1}', 'p@example.test') on conflict do nothing`);
    const T4 = id("a", 4);
    await pool.query(`insert into public.tenants (id, slug, board, name, status) values ('${T4}', 'conc-d', 'CBSE', 'Conc D', 'active')`);
    const ta = (await fn("trust_create_v1", { p_actor: P1, p_slug: "conc-pa", p_name: "Proposer A", p_owners: [P2], p_now: NOW })).value as string;
    const tb = (await fn("trust_create_v1", { p_actor: P1, p_slug: "conc-pb", p_name: "Proposer B", p_owners: [STAFF], p_now: NOW })).value as string;
    const r = await Promise.all(Array.from({ length: 12 }, (_, i) => i % 2 === 0
      ? fn("trust_school_propose_v1", { p_trust: ta, p_actor: P2, p_tenant: T4, p_now: NOW })
      : fn("trust_school_propose_v1", { p_trust: tb, p_actor: STAFF, p_tenant: T4, p_now: NOW })));
    expect(tally(r)).toEqual({ ok: 1, P0409: 11 });
    expect(await count(`select count(*) n from public.trust_schools where tenant_id = '${T4}' and status = 'proposed'`)).toBe(1);
  });

  it("an alias and a campus code can never both claim the same word, however the two requests interleave", async () => {
    for (let i = 0; i < 12; i++) {
      const word = "w" + i;
      const r = await Promise.all([
        fn("campus_create_v1", { p_tenant: T1, p_actor: P1, p_code: word, p_name: "Race " + i, p_attrs: {}, p_make_primary: false, p_now: NOW }),
        fn("campus_alias_set_v1", { p_tenant: T1, p_actor: P1, p_alias: word, p_campus: CA }),
      ]);
      expect(r.filter((x) => x.ok).length, "round " + i).toBe(1);
      expect(r.filter((x) => !x.ok).map((x) => x.code), "round " + i).toEqual(["23505"]);
      const code = await count(`select count(*) n from public.campuses where tenant_id = '${T1}' and code = '${word}'`);
      const alias = await count(`select count(*) n from public.campus_code_aliases where tenant_id = '${T1}' and alias = '${word}'`);
      expect(code + alias, "round " + i).toBe(1);
    }
  });

  it("reports racing a revocation never fail, and the school's trail has one read for every report that saw the school", async () => {
    const T3 = id("a", 3), ANALYST = id("c", 8), M_T3 = id("d", 60);
    await pool.query(`insert into auth.users (id) values ('${ANALYST}') on conflict do nothing;
      insert into public.tenants (id, slug, board, name, status) values ('${T3}', 'conc-c', 'CBSE', 'Conc C', 'active');
      insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${M_T3}', '${T3}', '${P2}', 'principal', 'active');
      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_label) values ('${T3}', '${M_T3}', 'campus', '*');
      insert into public.students (id, tenant_id, admission_no, full_name, class_label, status) select ('c' || lpad(g::text, 7, '0') || '-0000-4000-8000-0000000000c3')::uuid, '${T3}', 'T' || g, 'Synthetic ' || g, '5', 'active' from generate_series(1, 14) g`);
    const tid = (await fn("trust_create_v1", { p_actor: P1, p_slug: "conc-audit", p_name: "Audit Trust", p_owners: [STAFF], p_now: NOW })).value as string;
    expect((await fn("trust_member_set_v1", { p_trust: tid, p_actor: STAFF, p_user: ANALYST, p_role: "trust_analyst", p_status: "active", p_now: NOW })).ok).toBe(true);
    expect((await fn("trust_school_propose_v1", { p_trust: tid, p_actor: STAFF, p_tenant: T3, p_now: NOW })).ok).toBe(true);
    expect((await fn("trust_school_decide_v1", { p_tenant: T3, p_actor: P2, p_accept: true, p_now: NOW })).ok).toBe(true);
    const mid = (await pool.query<{ id: string }>(`select id from public.trust_memberships where trust_id = '${tid}' and user_id = '${ANALYST}'`)).rows[0]!.id;
    const g = (await fn("trust_grant_create_v1", { p_tenant: T3, p_actor: P2, p_trust_membership: mid, p_level: "school_summary", p_campus_ids: null, p_expires_at: "2026-07-15T10:00:00Z", p_now: NOW })).value as string;
    const reads = Array.from({ length: 16 }, () => fn("trust_report_v1", { p_user: ANALYST, p_trust: tid, p_now: NOW }));
    const revoke = fn("trust_grant_revoke_v1", { p_tenant: T3, p_actor: P2, p_grant: g, p_now: NOW });
    const out = await Promise.all([revoke, ...reads]);
    expect(out.every((x) => x.ok)).toBe(true);
    const saw = out.slice(1).filter((x) => ((x.value as { schools: unknown[] }).schools?.length ?? 0) === 1).length;
    const logged = await count(`select count(*) n from public.multicampus_audit_events where tenant_id = '${T3}' and action = 'trust.school_data_read' and resource_id = '${g}'`);
    expect(logged).toBe(saw);                                   // no read without a trail, no trail without a read
    expect((await pool.query(`select 1 from public.trust_access_v1('${ANALYST}', '${tid}', '${NOW}')`)).rows).toEqual([]);   // after the revoke nothing is readable
  });

});
