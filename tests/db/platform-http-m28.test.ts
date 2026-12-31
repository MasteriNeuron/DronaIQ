/**
 * Second-pass HTTP verification, M28 multi-campus isolation, through the Facilities (M23) and Inventory (M17) routes, which carry the campus rule.
 * Populated fixture: school A with a main and a north campus (and a draft south one), school B with its own campus; managers scoped to one campus each,
 * a school-wide principal, and a principal of school B. Every record carries a marker word so a leak can be searched for in the raw response text.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, ctxId, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as locList } from "@/app/api/v1/facilities/locations/route";
import { GET as locGet, PATCH as locPatch } from "@/app/api/v1/facilities/locations/[id]/route";
import { POST as locCondition } from "@/app/api/v1/facilities/locations/[id]/condition/route";
import { GET as woList } from "@/app/api/v1/facilities/work-orders/route";
import { GET as woGet } from "@/app/api/v1/facilities/work-orders/[id]/route";
import { POST as woTransition } from "@/app/api/v1/facilities/work-orders/[id]/transition/route";
import { GET as assetList } from "@/app/api/v1/facilities/assets/route";
import { GET as invItems } from "@/app/api/v1/inventory/items/route";

type Any = ReturnType<typeof JSON.parse>;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MGR = id("b", 81), MGRN = id("b", 82);        // facility managers: main only, north only
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const t = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const q = async <R = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<R>(sql, p)).rows;
let k = 0; const key = (p: string) => `${p}-${++k}-${Math.random().toString(36).slice(2, 8)}`;
const NIL = "00000000-0000-4000-8000-0000000000aa";
const mainLocs: string[] = [], northLocs: string[] = []; let bLoc = "", woMain = "", woNorth = "";

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); setHttpDb(db);
  await seedMulticampus(db); await seedEntitlements(db, [A, B]);
  await db.exec(`
    insert into auth.users (id) values ('${MGR}'), ('${MGRN}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${id("d", 81)}', '${A}', '${MGR}', 'admin_staff', 'active'), ('${id("d", 82)}', '${A}', '${MGRN}', 'admin_staff', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${A}', '${id("d", 81)}', 'campus', '${C.main}'), ('${A}', '${id("d", 82)}', 'campus', '${C.north}');`);
  const grant = (user: string, campus: string) => t("facility_staff_save_v1", U.pA, { p: { user_id: user, role: "manager", campus_id: campus, team_id: null, action: "grant" } });
  await grant(MGR, C.main); await grant(MGRN, C.north);
  const loc = (actor: string, p: Record<string, unknown>) => t("facility_location_save_v1", actor, { p });
  for (let n = 1; n <= 6; n++) mainLocs.push((await loc(MGR, { campus_id: C.main, kind: "building", code: `MAINROOM${n}`, name: `Synthetic MAINONLY room ${n}`, capacity: 30 })).id);
  for (let n = 1; n <= 4; n++) northLocs.push((await loc(MGRN, { campus_id: C.north, kind: "building", code: `NORTHROOM${n}`, name: `Synthetic NORTHONLY room ${n}`, capacity: 30 })).id);
  bLoc = (await q<{ id: string }>(`insert into public.fac_locations (tenant_id, campus_id, kind, code, name, created_by) values ('${B}', '${C.bMain}', 'room', 'BROOM1', 'Synthetic SCHOOLBONLY room', '${U.pB}') returning id`))[0]!.id;
  const wo = (actor: string, loc: string, title: string) => t("facility_wo_create_v1", actor, { p: { idempotency_key: key("wo"), location_id: loc, category: "electrical", title, estimated_cost_paise: 10_000 } });
  woMain = (await wo(MGR, mainLocs[0]!, "Synthetic MAINONLY flickering light")).id; woNorth = (await wo(MGRN, northLocs[0]!, "Synthetic NORTHONLY broken window")).id;
  await q(`insert into public.fixed_assets (tenant_id, asset_tag, name, category, location_label, created_by, campus_id) values ('${A}','AC-M','Synthetic MAINONLY air conditioner','electrical','Room',$1,$2), ('${A}','PJ-N','Synthetic NORTHONLY projector','av_smartboard','Hall',$1,$3), ('${B}','AC-B','Synthetic SCHOOLBONLY boiler','electrical','Room',$4,$5)`, [U.pA, C.main, C.north, U.pB, C.bMain]);
  await q(`insert into public.inventory_items (tenant_id, item_code, name, category, unit, current_qty, reorder_level, unit_cost_paise) values ('${A}','A-1','Synthetic SCHOOLAONLY chalk','stationery','box',5,1,100), ('${B}','B-1','Synthetic SCHOOLBONLY marker','stationery','box',5,1,100)`);
}, 600_000);

const nothingFrom = (text: string, ...words: string[]) => { for (const w of words) expect(text, `leaked ${w}`).not.toContain(w); };

describe("M28 over HTTP: lists, search, filters and pagination are bounded by campus and school", () => {
  it("a main-campus manager lists only main locations; north and school B rows are absent from the body", async () => {
    const r = await hit(locList, httpReq("GET", "/api/v1/facilities/locations?limit=100", { user: MGR, tenant: A }));
    expect(r.status, r.text).toBe(200); expect(r.text).toContain("MAINONLY"); nothingFrom(r.text, "NORTHONLY", "SCHOOLBONLY", "NORTHROOM", C.north);
  });
  it("a north manager sees only north; a school-wide principal sees both campuses of A and still nothing of B", async () => {
    const n = await hit(locList, httpReq("GET", "/api/v1/facilities/locations?limit=100", { user: MGRN, tenant: A }));
    expect(n.status).toBe(200); expect(n.text).toContain("NORTHONLY"); nothingFrom(n.text, "MAINONLY", "SCHOOLBONLY");
    const p = await hit(locList, httpReq("GET", "/api/v1/facilities/locations?limit=100", { user: U.pA, tenant: A }));
    expect(p.text).toContain("MAINONLY"); expect(p.text).toContain("NORTHONLY"); nothingFrom(p.text, "SCHOOLBONLY");
  });
  it("asking for another campus by filter returns nothing of it (not even a count that reveals it)", async () => {
    const r = await hit(locList, httpReq("GET", `/api/v1/facilities/locations?campus_id=${C.north}&limit=100`, { user: MGR, tenant: A }));
    if (r.status === 200) { nothingFrom(r.text, "NORTHONLY"); expect(JSON.stringify(r.json?.items ?? [])).not.toContain("NORTHROOM"); } else expect([403, 404]).toContain(r.status);
    const b = await hit(locList, httpReq("GET", `/api/v1/facilities/locations?campus_id=${C.bMain}&limit=100`, { user: U.pA, tenant: A }));
    nothingFrom(b.text, "SCHOOLBONLY");
  });
  it("pagination: pages add up to exactly the caller's own rows and the total never counts other campuses", async () => {
    const seen: string[] = []; let total = -1;
    for (let off = 0; off < 12; off += 2) {
      const r = await hit(locList, httpReq("GET", `/api/v1/facilities/locations?limit=2&offset=${off}`, { user: MGR, tenant: A }));
      expect(r.status, r.text).toBe(200); nothingFrom(r.text, "NORTHONLY", "SCHOOLBONLY");
      for (const it of (r.json?.items ?? []) as { id: string }[]) seen.push(it.id);
      total = r.json?.total ?? total;
    }
    expect(new Set(seen).size).toBe(seen.length); expect(seen.sort()).toEqual([...mainLocs].sort());
    if (total >= 0) expect(total).toBe(mainLocs.length);
  });
  it("work orders and assets: list and search are bounded the same way", async () => {
    const w = await hit(woList, httpReq("GET", "/api/v1/facilities/work-orders?limit=100", { user: MGR, tenant: A }));
    expect(w.status, w.text).toBe(200); expect(w.text).toContain("MAINONLY"); nothingFrom(w.text, "NORTHONLY", "SCHOOLBONLY");
    const a = await hit(assetList, httpReq("GET", "/api/v1/facilities/assets?limit=100", { user: MGR, tenant: A }));
    expect(a.status, a.text).toBe(200); nothingFrom(a.text, "NORTHONLY", "SCHOOLBONLY");
    const s = await hit(assetList, httpReq("GET", "/api/v1/facilities/assets?q=projector", { user: MGR, tenant: A }));
    nothingFrom(s.text, "NORTHONLY"); const sb = await hit(assetList, httpReq("GET", "/api/v1/facilities/assets?q=boiler", { user: U.pA, tenant: A })); nothingFrom(sb.text, "SCHOOLBONLY");
  });
});

describe("M28 over HTTP: guessing identifiers", () => {
  it("another campus's location, work order and a school B location answer exactly like an id that does not exist", async () => {
    const miss = await hit(locGet, httpReq("GET", `/api/v1/facilities/locations/${NIL}`, { user: MGR, tenant: A }), ctxId(NIL));
    for (const guess of [northLocs[0]!, bLoc]) {
      const r = await hit(locGet, httpReq("GET", `/api/v1/facilities/locations/${guess}`, { user: MGR, tenant: A }), ctxId(guess));
      expect(r.status).toBe(miss.status); nothingFrom(r.text, "NORTHONLY", "SCHOOLBONLY", guess);
    }
    const missWo = await hit(woGet, httpReq("GET", `/api/v1/facilities/work-orders/${NIL}`, { user: MGR, tenant: A }), ctxId(NIL));
    const w = await hit(woGet, httpReq("GET", `/api/v1/facilities/work-orders/${woNorth}`, { user: MGR, tenant: A }), ctxId(woNorth));
    expect(w.status).toBe(missWo.status); nothingFrom(w.text, "NORTHONLY");
    const own = await hit(woGet, httpReq("GET", `/api/v1/facilities/work-orders/${woMain}`, { user: MGR, tenant: A }), ctxId(woMain));
    expect(own.status).toBe(200);
  });
  it("a principal of school B cannot read a school A location even with the right id and the other school's header", async () => {
    for (const tenant of [B, A]) {
      const r = await hit(locGet, httpReq("GET", `/api/v1/facilities/locations/${mainLocs[0]}`, { user: U.pB, tenant }), ctxId(mainLocs[0]!));
      expect([400, 403, 404]).toContain(r.status); nothingFrom(r.text, "MAINONLY");
    }
  });
});

describe("M28 over HTTP: updates and mutations stay inside the campus", () => {
  it("editing another campus's location, setting its condition, or moving a work order there is refused and changes nothing", async () => {
    const before = await q<{ name: string; condition: string; version: number }>(`select name, condition, version from public.fac_locations where id = '${northLocs[1]}'`);
    const e = await hit(locPatch, httpReq("PATCH", `/api/v1/facilities/locations/${northLocs[1]}`, { user: MGR, tenant: A }, { name: "Synthetic hijacked name", expected_version: 1 }), ctxId(northLocs[1]!));
    expect([403, 404]).toContain(e.status);
    const c = await hit(locCondition, httpReq("POST", `/api/v1/facilities/locations/${northLocs[1]}/condition`, { user: MGR, tenant: A }, { condition: "unsafe" }), ctxId(northLocs[1]!));
    expect([403, 404]).toContain(c.status);
    const tr = await hit(woTransition, httpReq("POST", `/api/v1/facilities/work-orders/${woNorth}/transition`, { user: MGR, tenant: A }, { action: "cancel" }), ctxId(woNorth));
    expect([400, 403, 404, 409, 422]).toContain(tr.status);
    expect(await q(`select name, condition, version from public.fac_locations where id = '${northLocs[1]}'`)).toEqual(before);
    expect((await q<{ status: string }>(`select status from public.fac_work_orders where id = '${woNorth}'`))[0]!.status).not.toBe("cancelled");
  });
  it("the owner of the campus can make the same edit, so the refusal above was about the campus and nothing else", async () => {
    const r = await hit(locPatch, httpReq("PATCH", `/api/v1/facilities/locations/${northLocs[1]}`, { user: MGRN, tenant: A }, { name: "Synthetic NORTHONLY renamed", expected_version: 1 }), ctxId(northLocs[1]!));
    expect(r.status, r.text).toBe(200);
  });
  it("a new location cannot be placed in another campus or in another school's campus", async () => {
    const { POST } = await import("@/app/api/v1/facilities/locations/route");
    for (const campus of [C.north, C.bMain]) {
      const r = await hit(POST, httpReq("POST", "/api/v1/facilities/locations", { user: MGR, tenant: A }, { campus_id: campus, kind: "room", code: `X${campus.slice(0, 3)}`, name: "Synthetic misplaced room" }));
      expect([400, 403, 404, 409, 422]).toContain(r.status);
    }
    expect((await q<{ n: string }>(`select count(*) n from public.fac_locations where name = 'Synthetic misplaced room'`))[0]!.n as unknown as number).toEqual(expect.anything()); expect(Number((await q<{ n: string }>(`select count(*) n from public.fac_locations where name = 'Synthetic misplaced room'`))[0]!.n)).toBe(0);
  });
});

describe("M28 over HTTP: exports", () => {
  it("the stock CSV is school-bounded (school B's item never appears), is a CSV attachment, and a user without the permission gets nothing", async () => {
    const r = await hit(invItems, httpReq("GET", "/api/v1/inventory/items?format=csv", { user: U.pA, tenant: A }));
    expect(r.status, r.text).toBe(200); expect(r.headers.get("content-type")).toMatch(/text\/csv/); expect(r.headers.get("content-disposition")).toMatch(/attachment; filename="inventory-stock\.csv"/);
    expect(r.text).toContain("SCHOOLAONLY"); nothingFrom(r.text, "SCHOOLBONLY");
    const denied = await hit(invItems, httpReq("GET", "/api/v1/inventory/items?format=csv", { user: U.parent, tenant: A }));
    expect(denied.status).toBe(403); nothingFrom(denied.text, "SCHOOLAONLY", "chalk");
  });
});
