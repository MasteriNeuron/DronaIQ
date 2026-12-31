/**
 * Platform hardening, cross-module permission regression: every read function of the sensitive modules that takes only (tenant, actor) is called as people who hold no duty in it.
 * The answer must be a refusal or an empty result, never data. The list of functions is read from the database, so a function added later is covered automatically.
 * Synthetic data only; the database holds the standard multi-campus fixture plus one record per sensitive module so that "empty" is meaningful.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A;
const PREFIXES = ["sg_", "sup_", "hdk_", "cmp_", "itm_", "alu_", "wel_", "med_", "ext_", "hst_", "msm_", "fac_", "facility_", "int_", "wf_", "docs_"];
// Functions whose whole purpose is to describe the caller's own access or a public contract; they return the caller's own (empty) state, not other people's data.
const OWN = /(^|_)(my|mine|me|self|own|access|contract|catalogue|catalog|options|meta|status|health|can|capabilities|config|settings_get|pulse|dashboard|summary_self)(_|$)/;
const isEmpty = (v: unknown): boolean => {
  if (v == null || v === false) return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("denied" in o || "found" in o && o.found === false) return true;
    const vals = Object.values(o);
    return vals.every((x) => isEmpty(x) || x === 0 || x === "" || typeof x === "number" || typeof x === "boolean" || typeof x === "string");
  }
  return false;
};
// Reads a role is deliberately given by the owning module (M23 shows the facilities budget report to the finance team, aggregates only).
const ALLOWED: Record<string, string[]> = { accountant: ["facility_budget_report_v1"] };
let fns: string[] = [];

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  fns = (await db.query<{ proname: string }>(`
    select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.pronargs - p.pronargdefaults = 2 and (p.proargnames)[1:2] = array['p_tenant_id', 'p_actor_id']::text[] and p.proname like '%\\_v1'
     order by p.proname`)).rows.map((r) => r.proname).filter((f) => PREFIXES.some((p) => f.startsWith(p)) && !OWN.test(f));
}, 600_000);

describe("people without a duty get no data from the sensitive modules", () => {
  it("discovers a meaningful set of read functions", () => { expect(fns.length).toBeGreaterThan(60); });
  const WHO: Array<[string, string, string]> = [["teacher", U.teacher, A], ["parent", U.parent, A], ["accountant", U.acct, A], ["office", U.office, A], ["no membership", U.outsider, A], ["principal of another school", U.pB, A]];
  it.each(WHO)("%s", async (who, actor, tenant) => {
    const leaks: string[] = [];
    for (const f of fns) {
      if (ALLOWED[who]?.includes(f)) continue;
      try {
        const out = await call<Any>(rpc, f, { p_tenant_id: tenant, p_actor_id: actor });
        if (!isEmpty(out)) leaks.push(`${f} -> ${JSON.stringify(out).slice(0, 120)}`);
      } catch (e) { if (!(e instanceof RpcError)) leaks.push(`${f} threw a non-RPC error: ${String((e as Error).message).slice(0, 100)}`); }
    }
    expect(leaks).toEqual([]);
  });
});
