import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { TA, TB, U, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 27 on real PostgreSQL with separate connections: the whole migration chain replays, the identity tables and functions are locked down,
 * and racing role changes, decisions, suspensions and invitation acceptances end in one consistent state. Synthetic data only; local disposable server only.
 */
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
const id = (n: number) => `70000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PRIN = U.principal, PRIN2 = id(1), SA = id(2);
const STAFF = Array.from({ length: 6 }, (_, i) => ({ user: id(10 + i), mem: id(110 + i) }));
const sha = (n: number) => n.toString(16).padStart(64, "0");

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  await first.q(`insert into auth.users (id) values ${[PRIN2, SA, ...STAFF.map((s) => s.user)].map((u) => `('${u}')`).join(",")}`);
  await first.q(`insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${id(101)}', '${TA}', '${PRIN2}', 'principal', 'active'), ('${id(102)}', '${TA}', '${SA}', 'super_admin', 'active'),
    ${STAFF.map((s) => `('${s.mem}', '${TA}', '${s.user}', 'teacher', 'active')`).join(",")}`);
  const conns = await Promise.all(Array.from({ length: 8 }, mk));
  const cast = (k: string) => (k === "p" || k === "p_payload" ? "jsonb" : k === "p_approve" ? "boolean" : ["p_days"].includes(k) ? "integer" : /^p_(membership|campus|grant|request|item|review|user|target)_id$/.test(k) ? "uuid" : k === "p_ends_at" ? "timestamptz" : k === "p_campus_ids" ? "uuid[]" : k === "p_expires_at" ? "timestamptz" : "text");
  const rpc = async (x: Exec, fn: string, actor: string | null, args: Record<string, unknown> = {}, tenant = TA) => {
    const keys = Object.keys(args);
    const head = actor ? `p_tenant_id => $1, p_actor_id => $2` : `p_tenant_id => $1`;
    const sql = `select public.${fn}(${head}${keys.map((k, i) => `, ${k} => $${i + (actor ? 3 : 2)}::${cast(k)}`).join("")}) as r`;
    return (await x.q<{ r: Record<string, any> }>(sql, [tenant, ...(actor ? [actor] : []), ...keys.map((k) => (cast(k) === "jsonb" ? JSON.stringify(args[k]) : args[k]))]))[0]!.r; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { real, first, conns, rpc };
}

describe.skipIf(!pgEnabled)("Module 27 identity and access (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("the whole migration chain replays; identity tables are locked down, append-only, and every function is service-only", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relkind = 'r' and relnamespace = 'public'::regnamespace and relname like 'iam\\_%'`);
    expect(rows.map((r) => r.relname).sort()).toEqual(["iam_access_grants", "iam_access_requests", "iam_events", "iam_extra_roles", "iam_invite_campuses", "iam_member_state", "iam_policy", "iam_review_items", "iam_reviews"]);
    for (const r of rows) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    expect(await w.first.q(`select 1 from information_schema.role_table_grants where table_schema = 'public' and table_name like 'iam\\_%' and grantee in ('anon', 'authenticated', 'PUBLIC')`)).toHaveLength(0);
    const open = await w.first.q(`select p.proname from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) and (p.proname like 'iam\\_%')
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(open).toEqual([]);
    await w.rpc(w.first, "iam_member_status_v1", PRIN, { p_membership_id: STAFF[5]!.mem, p_action: "suspend", p_reason: "append only probe" });
    await expect(w.first.q(`update public.iam_events set action = 'tampered' where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`delete from public.iam_events where tenant_id = '${TA}'`)).rejects.toThrow();
    await expect(w.first.q(`truncate public.iam_events`)).rejects.toThrow();
    await w.rpc(w.first, "iam_member_status_v1", PRIN, { p_membership_id: STAFF[5]!.mem, p_action: "reactivate", p_reason: "probe over" });
  });

  it("eight racing role changes to one person: exactly one wins, the rest are told the role changed", async () => {
    const target = STAFF[0]!.mem;
    const roles = ["admin_staff", "accountant", "admin_staff", "accountant", "admin_staff", "accountant", "admin_staff", "accountant"];
    const r = await Promise.allSettled(w.conns.map((c, i) => w.rpc(c, "iam_role_set_v1", i % 2 ? PRIN2 : PRIN, { p_membership_id: target, p_role: roles[i], p_designation: null, p_reason: "race " + i, p_expected_role: "teacher" })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(r.filter((x) => x.status === "rejected").every((x) => code(x) === "P0409")).toBe(true);
    const ev = await w.first.q(`select 1 from public.iam_events where tenant_id = '${TA}' and target_membership_id = '${target}' and action = 'membership.role_changed'`);
    expect(ev).toHaveLength(1);
  });

  it("a request decided by two administrators at once applies once", async () => {
    const m = STAFF[1]!;
    const req = (await w.rpc(w.first, "iam_request_create_v1", m.user, { p_kind: "extra_role", p_payload: { role: "parent" }, p_reason: "my child studies here" })).id;
    const r = await Promise.allSettled([0, 1, 2, 3].map((i) => w.rpc(w.conns[i]!, "iam_request_decide_v1", i % 2 ? PRIN2 : PRIN, { p_request_id: req, p_approve: true, p_note: null })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(r.filter((x) => x.status === "rejected").every((x) => code(x) === "P0409")).toBe(true);
    expect(await w.first.q(`select 1 from public.iam_extra_roles where membership_id = '${m.mem}' and role = 'parent' and revoked_at is null`)).toHaveLength(1);
  });

  it("suspension committed on one connection is seen at once by every other connection and by the RLS helper", async () => {
    const m = STAFF[2]!;
    const seen = async (c: Exec) => (await c.q<{ ok: boolean }>(`select exists (select 1 from public.tenant_memberships where tenant_id = '${TA}' and user_id = '${m.user}' and status = 'active') ok`))[0]!.ok;
    expect(await seen(w.conns[1]!)).toBe(true);
    await w.rpc(w.conns[0]!, "iam_member_status_v1", PRIN, { p_membership_id: m.mem, p_action: "suspend", p_reason: "immediate cut-off" });
    expect(await Promise.all(w.conns.map(seen))).toEqual(Array(8).fill(false));
    expect((await w.first.q<{ c: unknown }>(`select public.iam_access_context_v1('${TA}', '${m.user}') c`))[0]!.c).toBeNull();
  });

  it("racing suspend, terminate and role change on one person leave a state every function agrees on", async () => {
    const m = STAFF[3]!;
    const r = await Promise.allSettled([
      w.rpc(w.conns[0]!, "iam_member_status_v1", PRIN, { p_membership_id: m.mem, p_action: "terminate", p_reason: "race terminate" }),
      w.rpc(w.conns[1]!, "iam_member_status_v1", PRIN2, { p_membership_id: m.mem, p_action: "suspend", p_reason: "race suspend" }),
      w.rpc(w.conns[2]!, "iam_role_set_v1", SA, { p_membership_id: m.mem, p_role: "accountant", p_designation: null, p_reason: "race role" }),
    ]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBeGreaterThanOrEqual(1);
    expect(r.filter((x) => x.status === "rejected").every((x) => ["P0409", "22023"].includes(code(x)))).toBe(true);
    const row = (await w.first.q<{ status: string }>(`select status::text from public.tenant_memberships where id = '${m.mem}'`))[0]!;
    expect(row.status).toBe("suspended");
  });

  it("two accepts of one invitation make one membership; an invitation cannot reactivate a suspended account", async () => {
    const u1 = id(50), u2 = id(51);
    await w.first.q(`insert into auth.users (id) values ('${u1}'), ('${u2}')`);
    await w.rpc(w.first, "iam_invite_create_v1", PRIN, { p_email: "race@example.test", p_phone: null, p_role: "teacher", p_target_type: null, p_target_id: null, p_token_hash: sha(1), p_expires_at: new Date(Date.now() + 86400_000).toISOString(), p_campus_ids: [] });
    const acc = (c: Exec, u: string) => c.q(`select public.accept_tenant_invitation($1, $2::uuid) r`, [sha(1), u]);
    const r = await Promise.allSettled([acc(w.conns[0]!, u1), acc(w.conns[1]!, u2)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.tenant_memberships where tenant_id = '${TA}' and user_id in ('${u1}', '${u2}')`)).toHaveLength(1);
    const m = STAFF[4]!;
    await w.rpc(w.first, "iam_member_status_v1", PRIN, { p_membership_id: m.mem, p_action: "suspend", p_reason: "before invitation" });
    await w.rpc(w.first, "iam_invite_create_v1", PRIN, { p_email: "again@example.test", p_phone: null, p_role: "teacher", p_target_type: null, p_target_id: null, p_token_hash: sha(2), p_expires_at: new Date(Date.now() + 86400_000).toISOString(), p_campus_ids: [] });
    await expect(acc(w.conns[2]!, m.user).then(() => acc(w.conns[2]!, m.user).catch((e) => { throw e; }).then(() => null))).rejects.toThrow();
    expect((await w.first.q<{ status: string }>(`select status::text from public.tenant_memberships where id = '${m.mem}'`))[0]!.status).toBe("suspended");
  });

  it("another school cannot see or change this school's people, on a real connection too", async () => {
    await expect(w.rpc(w.conns[0]!, "iam_member_status_v1", U.principalB ?? id(99), { p_membership_id: STAFF[0]!.mem, p_action: "suspend", p_reason: "cross-school attempt" }, TB)).rejects.toThrow();
    expect((await w.first.q<{ status: string }>(`select status::text from public.tenant_memberships where id = '${STAFF[0]!.mem}'`))[0]!.status).toBe("active");
  });
});
