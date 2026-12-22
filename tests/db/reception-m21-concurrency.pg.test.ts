import { afterAll, describe, expect, it } from "vitest";
import { createRealDb, pgEnabled } from "./pgReal";
import { S, TA, U, seedLib, type Exec } from "./lib-fixture";

/**
 * Module 21 on real PostgreSQL with separate connections: every migration of this branch applied in order (the migration replay check),
 * then racing writers on the same visitor, the same child and the same phone number. Synthetic data only. Runs only against a local, disposable server.
 */
const G1 = "40000000-0000-4000-8000-000000000a01";
const code = (r: PromiseSettledResult<unknown>) => (r.status === "rejected" ? ((r.reason as { code?: string }).code ?? String(r.reason)) : "ok");
let n = 0;
const phone = () => `+9198222${String(10000 + ++n)}`;

async function world() {
  const real = await createRealDb();
  const mk = async (): Promise<Exec> => { const c = await real.conn(); return { q: async <T,>(sql: string, p: unknown[] = []) => (await c.query(sql, p)).rows as T[] }; };
  const first = await mk(); await seedLib(first);
  await first.q(`update public.student_guardians set can_pickup = true where student_id = $1`, [S.s1]);
  const conns = [await mk(), await mk(), await mk(), await mk(), await mk(), await mk()];
  const rpc = async (x: Exec, fn: string, actor: string, args: Record<string, unknown>) => {
    const keys = Object.keys(args);
    const sql = `select public.${fn}(p_tenant_id => $1, p_actor_id => $2${keys.map((k, i) => `, ${k} => $${i + 3}::${k === "p" ? "jsonb" : k === "p_id" ? "uuid" : k === "p_id_checked" ? "boolean" : "text"}`).join("")}) as r`;
    return (await x.q<{ r: Record<string, any> }>(sql, [TA, actor, ...keys.map((k) => (k === "p" ? JSON.stringify(args[k]) : args[k]))]))[0]!.r; // eslint-disable-line @typescript-eslint/no-explicit-any
  };
  return { real, first, conns, rpc };
}
const walkIn = (over: Record<string, unknown> = {}) => ({ visit_kind: "walk_in", visitor_name: "Synthetic Visitor", phone: phone(), purpose: "Meet the accountant", ...over });

describe.skipIf(!pgEnabled)("Module 21 reception (real PostgreSQL)", () => {
  let w: Awaited<ReturnType<typeof world>>;
  afterAll(async () => { await w?.real.drop(); });

  it("the whole migration chain replays and the reception tables are locked down", async () => {
    w = await world();
    const rows = await w.first.q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relname in ('reception_blocklist','reception_pickup_handovers','reception_visit_documents')`);
    expect(rows).toHaveLength(3); for (const r of rows) { expect(r.relrowsecurity).toBe(true); expect(r.relforcerowsecurity).toBe(true); }
    const fns = await w.first.q<{ n: number }>(`select count(*)::int as n from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'reception\\_%\\_v1'`);
    expect(fns[0]!.n).toBeGreaterThanOrEqual(29);
  });

  it("six desks check in the same expected visitor at once: one check-in stands, the rest are refused", async () => {
    const v = (await w.rpc(w.first, "reception_visit_create_v1", U.admin, { p: walkIn({ visit_kind: "contractor", company_name: "Synthetic Works", expected_start: new Date().toISOString(), valid_until: new Date(Date.now() + 864e5).toISOString().slice(0, 10) }) })).visit;
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "reception_visit_checkin_v1", U.admin, { p_id: v.id, p: { id_proof_type: "pan" } })));
    expect(rs.filter((r) => code(r) === "ok")).toHaveLength(1);
    expect(rs.filter((r) => code(r) === "P0409")).toHaveLength(5);
    expect((await w.first.q<{ status: string }>(`select status from public.gate_visitors where id = $1`, [v.id]))[0]!.status).toBe("checked_in");
  });

  it("six walk-ins with the same phone number at once: at most one open visit for that number", async () => {
    const same = phone();
    const rs = await Promise.allSettled(w.conns.map((c, i) => w.rpc(c, "reception_visit_create_v1", U.admin, { p: walkIn({ phone: same, visitor_name: `Synthetic Racer ${i}` }) })));
    expect(rs.filter((r) => code(r) === "ok").length).toBeGreaterThanOrEqual(1);
    expect(rs.filter((r) => code(r) === "ok" || code(r) === "P0409")).toHaveLength(6);
    const open = await w.first.q(`select 1 from public.gate_visitors where tenant_id = $1 and phone_norm = right(regexp_replace($2, '\\D', '', 'g'), 10) and status in ('expected','pending_host_approval','approved','checked_in')`, [TA, same]);
    expect(open.length).toBeLessThanOrEqual(1);
  });

  it("pass numbers and codes stay unique when many walk-ins arrive together", async () => {
    await Promise.allSettled(Array.from({ length: 18 }, (_, i) => w.rpc(w.conns[i % 6]!, "reception_visit_create_v1", U.admin, { p: walkIn() })));
    expect(await w.first.q(`select pass_no from public.gate_visitors where tenant_id = $1 and pass_no is not null group by pass_no having count(*) > 1`, [TA])).toHaveLength(0);
    expect(await w.first.q(`select pass_code from public.gate_visitors where pass_code is not null group by pass_code having count(*) > 1`)).toHaveLength(0);
  });

  it("six pickup requests for one child at once: exactly one open pickup", async () => {
    const rs = await Promise.allSettled(w.conns.map((c) => w.rpc(c, "reception_pickup_request_v1", U.admin, { p: { student_id: S.s1, guardian_id: G1, reason: "Doctor appointment", verification_method: "guardian_in_person" } })));
    expect(rs.filter((r) => code(r) === "ok")).toHaveLength(1);
    expect(rs.filter((r) => code(r) === "P0409")).toHaveLength(5);
  });

  it("three desks hand the same child over at once: one handover record, one release", async () => {
    const open = (await w.first.q<{ id: string }>(`select id from public.student_gate_passes where student_id = $1 and status not in ('exited','cancelled','denied','expired')`, [S.s1]))[0]!;
    const ap = await w.rpc(w.first, "reception_pickup_decide_v1", U.principal, { p_id: open.id, p_decision: "approve" });
    expect(ap.approved).toBe(true);
    const rs = await Promise.allSettled([0, 1, 2].map((i) => w.rpc(w.conns[i]!, "reception_pickup_handover_v1", U.admin, { p_id: open.id, p_id_checked: true })));
    expect(rs.filter((r) => r.status === "fulfilled" && (r.value as { released?: boolean }).released === true)).toHaveLength(1);
    expect(await w.first.q(`select 1 from public.reception_pickup_handovers where pass_id = $1`, [open.id])).toHaveLength(1);
  });

  it("another school's staff cannot act on this school's visit", async () => {
    const v = (await w.rpc(w.first, "reception_visit_create_v1", U.admin, { p: walkIn() })).visit;
    const rs = await Promise.allSettled([w.rpc(w.conns[0]!, "reception_visit_checkin_v1", U.adminB, { p_id: v.id, p: { id_proof_type: "pan" } })]);
    expect(code(rs[0]!)).not.toBe("ok");
    expect((await w.first.q<{ status: string }>(`select status from public.gate_visitors where id = $1`, [v.id]))[0]!.status).not.toBe("checked_in");
  });
});
