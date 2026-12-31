import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";
import type { PGlite } from "@electric-sql/pglite";
import { dropWhenIdle } from "./pgReal";
import { BOOTSTRAP, migrationFiles } from "./harness";
import { JSON_ARGS } from "./rpcAdapter";
import { seedMulticampus, T, U, C } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { createFinanceService } from "@/lib/modules/finance/service";
import { notify, NOTIFY_TEMPLATES } from "@/lib/modules/inventory-procurement/notify";

/**
 * Module 17 x Module 28 on a REAL PostgreSQL server: stock and campus rules under concurrent requests (PGlite has one connection and cannot race).
 * Runs only when DATABASE_URL names a disposable local server; it creates and drops its own database. Without it the file is skipped (report: NOT RUN).
 */
const URL_ = process.env.DATABASE_URL;
const LOCAL = !!URL_ && /@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(URL_);
type Any = ReturnType<typeof JSON.parse>;

describe.skipIf(!LOCAL)("campus-scoped stock and approvals on real PostgreSQL", () => {
  let admin: InstanceType<typeof pg.Client>, pool: InstanceType<typeof pg.Pool>, dbName = "";
  let intel: ReturnType<typeof createFinanceIntelligenceService>;
  const rpc: Rpc = {
    async rpc(fn, args = {}) {
      const keys = Object.keys(args);
      const params = keys.map((k) => { const v = args[k]; return Array.isArray(v) && !JSON_ARGS.has(k) ? `{${v.map((x) => `"${String(x)}"`).join(",")}}` : v && typeof v === "object" ? JSON.stringify(v) : v; });
      const c = await pool.connect();
      try {
        await c.query("set role service_role");
        const res = await c.query(`select * from public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")})`, params);
        return { data: res.fields.length === 1 && res.fields[0]!.name === fn ? (res.rows[0]?.[fn] ?? null) : res.rows, error: null };
      } catch (e) { const err = e as { code?: string; message: string }; return { data: null, error: { code: err.code, message: err.message } }; }
      finally { try { await c.query("reset role"); } finally { c.release(); } }
    },
  };
  const sql = async <R = Record<string, unknown>>(s: string, p: unknown[] = []) => (await pool.query<R>(s, p)).rows;
  const settle = async (ps: Array<Promise<unknown>>) => { const r = await Promise.allSettled(ps); return { ok: r.filter((x) => x.status === "fulfilled").length, failed: r.filter((x) => x.status === "rejected").map((x) => (x as PromiseRejectedResult).reason as RpcError) }; };
  const ctx = (userId: string, role: string) => ({ tenantId: T.A, userId, role: role as never });
  const inv = (fn: string, actor: string, data: Record<string, unknown>) => call<Any>(rpc, fn, { p_tenant_id: T.A, p_actor: actor, p_data: data });
  const move = (item: string, loc: string, by: string, type: string, qty: number) => call<Any>(rpc, "inventory_record_movement_at", { p_tenant_id: T.A, p_item_id: item, p_location_id: loc, p_txn_type: type, p_quantity: qty, p_department_name: "Office", p_issued_to_staff_id: null, p_reference_no: null, p_notes: null, p_recorded_by: by, p_approved_by: null });
  const stockAt = async (item: string, loc: string) => Number((await sql<{ qty: string }>(`select coalesce(sum(qty),0) qty from public.inventory_stock_levels where item_id=$1 and location_id=$2`, [item, loc]))[0]!.qty);
  let locMain = "", locNorth = "", n = 0;
  const newItem = async (main: number, north: number) => {
    const id = (await sql<{ id: string }>(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level) values ($1,$2,'x','stationery','box',0,0) returning id`, [T.A, `CC-${++n}`]))[0]!.id;
    await sql(`update public.inventory_items set current_qty=0 where id=$1`, [id]);
    if (main) await move(id, locMain, U.pA, "stock_in", main);
    if (north) await move(id, locNorth, U.pA, "stock_in", north);
    return id;
  };

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL_ }); await admin.connect();
    dbName = `m17c_${process.pid}_${Date.now() % 100000}`;
    await admin.query(`create database ${dbName}`);
    const u = new URL(URL_!); u.pathname = `/${dbName}`;
    pool = new pg.Pool({ connectionString: u.toString(), max: 24 });
    pool.on("error", () => undefined);
    const boot = BOOTSTRAP.replace(/create role (\w+) ([^;]*);/g, (_m, role: string, opts: string) => `do $$ begin if not exists (select 1 from pg_roles where rolname = '${role}') then create role ${role} ${opts}; end if; end $$;`);
    await pool.query(boot);
    for (const f of migrationFiles()) await pool.query(readFileSync(join(process.cwd(), "supabase", "migrations", f), "utf8"));
    await seedMulticampus({ exec: (s: string) => pool.query(s), query: (s: string, p?: unknown[]) => pool.query(s, p) } as unknown as PGlite);
    const fin = createFinanceService(rpc, { now: () => new Date("2026-12-01T05:00:00Z") });
    intel = createFinanceIntelligenceService(rpc, { now: () => new Date("2026-12-20T05:00:00Z") });
    await fin.years.create(ctx(U.pA, "principal"), { name: "FY 2026-27", starts_on: "2026-04-01", ends_on: "2027-03-31" });
    await sql(`insert into public.procurement_settings (tenant_id, min_quotations) values ($1, 0)`, [T.A]);
    locMain = (await inv("inventory_location_save_v1", U.pA, { code: "MAIN-STORE", name: "Main store" })).id;
    locNorth = (await inv("inventory_location_save_v1", U.pA, { code: "NORTH-STORE", name: "North store" })).id;
    await call(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "location", p_id: locMain, p_campus: C.main });
    await call(rpc, "m17_campus_set_v1", { p_tenant: T.A, p_actor: U.pA, p_kind: "location", p_id: locNorth, p_campus: C.north });
  }, 600_000);
  afterAll(async () => {
    await pool?.end().catch(() => undefined);
    if (admin) { await dropWhenIdle(admin, dbName).catch(() => undefined); await admin.end().catch(() => undefined); }
  });

  it("twelve people issuing the last five units at one campus: exactly five succeed, stock never goes negative", async () => {
    const item = await newItem(5, 0);
    const r = await settle(Array.from({ length: 12 }, () => move(item, locMain, U.cpMain, "issue", 1)));
    expect(r.ok).toBe(5);
    expect(await stockAt(item, locMain)).toBe(0);
    expect((await sql<{ n: string }>(`select count(*) n from public.inventory_transactions where item_id=$1 and txn_type='issue'`, [item]))[0]!.n).toBe("5");
    expect((await sql<{ campus_id: string }>(`select distinct campus_id from public.inventory_transactions where item_id=$1 and txn_type='issue'`, [item])).map((x) => x.campus_id)).toEqual([C.main]);
  });

  it("concurrent transfers between campuses are atomic: no stock is created or lost, and nothing is overdrawn", async () => {
    const item = await newItem(7, 3);
    const r = await settle(Array.from({ length: 8 }, () => inv("inventory_transfer_v1", U.pA, { item_id: item, from_location_id: locMain, to_location_id: locNorth, quantity: 2 })));
    expect(r.ok).toBe(3);                                         // 7 units at 2 each
    const [m, nth] = [await stockAt(item, locMain), await stockAt(item, locNorth)];
    expect(m).toBe(1); expect(nth).toBe(9); expect(m + nth).toBe(10);
    const t = await sql<{ from_campus_id: string; to_campus_id: string }>(`select from_campus_id, to_campus_id from public.inventory_transfers where item_id=$1`, [item]);
    expect(t).toHaveLength(3);
    expect(t.every((x) => x.from_campus_id === C.main && x.to_campus_id === C.north)).toBe(true);
  });

  it("opposite transfers at the same time do not deadlock and keep the total", async () => {
    const item = await newItem(20, 20);
    const jobs = Array.from({ length: 10 }, (_v, i) => inv("inventory_transfer_v1", U.pA, i % 2 ? { item_id: item, from_location_id: locMain, to_location_id: locNorth, quantity: 1 } : { item_id: item, from_location_id: locNorth, to_location_id: locMain, quantity: 1 }));
    const r = await settle(jobs);
    expect(r.ok).toBe(10);
    expect(await stockAt(item, locMain) + await stockAt(item, locNorth)).toBe(40);
  });

  it("a person scoped to the other campus cannot move stock even when racing an allowed person", async () => {
    const item = await newItem(10, 10);
    const r = await settle([
      ...Array.from({ length: 4 }, () => inv("inventory_transfer_v1", U.office, { item_id: item, from_location_id: locNorth, to_location_id: locMain, quantity: 1 })),   // office: north only
      ...Array.from({ length: 4 }, () => inv("inventory_transfer_v1", U.pA, { item_id: item, from_location_id: locNorth, to_location_id: locMain, quantity: 1 })),
    ]);
    expect(r.ok).toBe(4);
    expect(r.failed.every((e) => e.code === "42501")).toBe(true);
    expect(await stockAt(item, locNorth)).toBe(6); expect(await stockAt(item, locMain)).toBe(14);
  });

  it("two approvers deciding the same adjustment at once apply it once", async () => {
    const item = await newItem(10, 0);
    const req = await inv("inventory_adjustment_request_v1", U.pA, { item_id: item, location_id: locMain, txn_type: "adjustment_out", quantity: 4, reason: "Count found four missing" });
    const decide = (actor: string) => call(rpc, "inventory_adjustment_decide_v1", { p_tenant_id: T.A, p_actor: actor, p_request_id: req.id, p_decision: "approve", p_note: null });
    const r = await settle([decide(U.pA2), decide(U.pA2), decide(U.cpMain), decide(U.office)]);
    expect(await stockAt(item, locMain)).toBe(6);
    expect(r.ok).toBeGreaterThanOrEqual(1);
    expect((await sql<{ n: string }>(`select count(*) n from public.inventory_transactions where item_id=$1 and txn_type='adjustment_out'`, [item]))[0]!.n).toBe("1");
  });

  it("a duplicate notification request sent at once makes one event", async () => {
    const key = `dup-${Date.now()}`;
    await Promise.all(Array.from({ length: 8 }, () => notify(rpc, { tenantId: T.A, template: NOTIFY_TEMPLATES.poApproved, userIds: [U.pA], dedupeKey: key, variables: { po_no: "PO-DUP" } })));
    expect((await sql<{ n: string }>(`select count(*) n from public.domain_events where tenant_id=$1 and idempotency_key=$2`, [T.A, `m17:${key}`]))[0]!.n).toBe("1");
  });

  it("two principals approving one campus indent at once: it is approved once", async () => {
    const ind = (await intel.indents.create(ctx(U.office, "admin_staff"), { department_name: "Reception", purpose: "Race", lines: [{ item_name: "Pens", quantity: 1, estimated_unit_price_paise: 100 }] })) as Any;
    const r = await settle([intel.indents.decide(ctx(U.pA, "principal"), ind.id, {}), intel.indents.decide(ctx(U.pA2, "principal"), ind.id, {}), intel.indents.decide(ctx(U.cpMain, "principal"), ind.id, {})]);
    expect(r.ok).toBeGreaterThanOrEqual(1);
    expect((await sql<{ status: string }>(`select status from public.purchase_indents where id=$1`, [ind.id]))[0]!.status).toBe("approved");
  });
});
