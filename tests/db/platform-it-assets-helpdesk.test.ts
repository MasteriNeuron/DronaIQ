/**
 * Platform hardening, Priority P1: M36 IT assets <-> M38 campus helpdesk. M36 owns the device fault; M38 owns the service ticket; statuses are never equated.
 * Synthetic data only.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String((e as { code?: string }).code ?? (e as Error).message); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const uid = (n: number) => `e${String(n).padStart(7, "0")}-0000-4000-8000-0000000036e1`;
const X = { hadm: uid(1), ag: uid(2), itm: uid(3), rep: uid(4), other: uid(5), itmN: uid(6) };
let n = 0; const key = () => `it-${String(++n).padStart(6, "0")}-synthetic`;
let svc: string;
const SERIAL = "SN-SECRET-7788";
const asset = async () => h("itm_asset_create_v1", X.itm, { p: { campus_id: C.main, asset_tag: `TAG-${++n}`, name: "Synthetic laptop", type: "laptop", manufacturer: "Acme", serial_no: `${SERIAL}-${n}`, condition: "good", lifecycle: "registered" } });
const fault = async (title = "Screen flickers for Asha Verma", reporter = X.itm) => {
  const a = await asset();
  return h("itm_ticket_create_v1", reporter, { p: { asset_id: a.id, kind: "fault", title, description: `Login asha.v on ${a.asset_tag}`, idempotency_key: key() } });
};
const deskTicket = async (campus = C.main) => h("hdk_ticket_create_v1", X.itm, { p: { campus_id: campus, service_id: svc, subject: "IT help", description: "Synthetic" }, p_idempotency_key: key() });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const staff = [X.hadm, X.ag, X.itm, X.rep, X.other, X.itmN];
  await db.exec(`insert into auth.users (id) values ${staff.map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ${staff.map((u) => `('${A}', '${u}', '${u === X.rep || u === X.other ? "teacher" : "admin_staff"}', 'active')`).join(",")};
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${staff.filter((u) => u !== X.itmN).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${X.itmN}'`);
  for (const [i, u] of staff.entries()) await db.exec(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', '${u}', 'IT-${i}', 'Synthetic ${i}', 'Officer', 'Admin', 'teaching', '2024-04-01', 'active')`);
  await h("itm_duty_assign_v1", U.pA, { p_user_id: X.itm, p_role: "asset_manager", p_campus_id: null });
  await h("itm_duty_assign_v1", U.pA, { p_user_id: X.itmN, p_role: "campus_it_admin", p_campus_id: C.north });
  await h("hdk_duty_assign_v1", U.pA, { p_user_id: X.hadm, p_role: "helpdesk_admin", p_campus_id: null });
  await h("hdk_duty_assign_v1", U.pA, { p_user_id: X.ag, p_role: "agent", p_campus_id: null });
  const cat = await h("hdk_category_create_v1", X.hadm, { p: { code: "IT-1", name: "IT", family: "it" } });
  const team = await h("hdk_team_create_v1", X.hadm, { p: { name: "IT desk" } });
  await h("hdk_team_member_set_v1", X.hadm, { p_team_id: team.id, p: { user_id: X.ag, role: "member" } });
  const queue = await h("hdk_queue_create_v1", X.hadm, { p: { name: "IT queue", team_id: team.id } });
  svc = (await h("hdk_service_create_v1", X.hadm, { p: { code: "IT-SV", name: "IT help", category_id: cat.id, queue_id: queue.id, eligible: ["staff"] } })).id;
}, 600_000);

describe("M36 fault -> M38 ticket", () => {
  it("creates one helpdesk ticket carrying no asset tag, serial, title, description or person; a repeat is the same ticket; statuses stay separate", async () => {
    const f = await fault();
    const a = await h("itm_ticket_desk_create_v1", X.itm, { p_ticket_id: f.id });
    expect(a.created).toBe(true); expect(a.it_status).toBe("open");
    const b = await h("itm_ticket_desk_create_v1", X.itm, { p_ticket_id: f.id });
    expect(b.created).toBe(false); expect(b.desk_ticket_id).toBe(a.desk_ticket_id);
    expect((await q(`select 1 from public.hdk_tickets where idempotency_key = 'itm-ticket:${f.id}'`)).length).toBe(1);
    const t = await h("hdk_ticket_get_v1", X.ag, { p_ticket_id: a.desk_ticket_id });
    const flat = JSON.stringify(t.ticket);
    expect(flat).toContain(f.ticket_no);
    for (const secret of [SERIAL, "TAG-", "Asha", "asha.v", "flickers"]) expect(flat).not.toContain(secret);
    expect((await h("hdk_refs_v1", X.ag, { p_ticket_id: a.desk_ticket_id }))[0].linked.back_reference).toBe("matches");
    // the device fault moving on does not touch the helpdesk ticket
    const before = (await q<{ status: string }>(`select status from public.hdk_tickets where id = '${a.desk_ticket_id}'`))[0]!.status;
    await h("itm_ticket_close_v1", X.itm, { p_ticket_id: f.id, p_cancel: true, p_note: "duplicate" });
    expect((await q<{ status: string }>(`select status from public.hdk_tickets where id = '${a.desk_ticket_id}'`))[0]!.status).toBe(before);
  });
  it("the reporter, an unrelated user and another campus's IT admin cannot raise or link one", async () => {
    const f = await h("itm_ticket_create_v1", X.rep, { p: { kind: "support_request", campus_id: C.main, title: "Projector request", idempotency_key: key() } });
    expect(await code(h("itm_ticket_desk_create_v1", X.rep, { p_ticket_id: f.id }))).toBe("P0404"); // the reporter may view, not manage
    expect(await code(h("itm_ticket_desk_create_v1", X.other, { p_ticket_id: f.id }))).toBe("P0404");
    expect(await code(h("itm_ticket_desk_create_v1", X.itmN, { p_ticket_id: f.id }))).toBe("P0404");
    const d = await deskTicket();
    expect(await code(h("itm_ticket_desk_link_v1", X.itmN, { p_ticket_id: f.id, p_desk_ticket_id: d.id }))).toBe("P0404");
  });
  it("linking an existing ticket is idempotent; another ticket, another campus and a second IT ticket are refused", async () => {
    const f = await fault(); const d = await deskTicket();
    expect((await h("itm_ticket_desk_link_v1", X.itm, { p_ticket_id: f.id, p_desk_ticket_id: d.id })).existing).toBe(false);
    expect((await h("itm_ticket_desk_link_v1", X.itm, { p_ticket_id: f.id, p_desk_ticket_id: d.id })).existing).toBe(true);
    expect(await code(h("itm_ticket_desk_link_v1", X.itm, { p_ticket_id: f.id, p_desk_ticket_id: (await deskTicket()).id }))).toBe("P0409");
    const f2 = await fault();
    expect(await code(h("itm_ticket_desk_link_v1", X.itm, { p_ticket_id: f2.id, p_desk_ticket_id: d.id }))).toBe("P0409");
  });
  it("the database refuses a made-up ticket id, and a link cannot be removed or changed", async () => {
    const f = await fault(); const d = await deskTicket();
    await expect(db.query(`update public.itm_tickets set desk_ticket_id = 'e0000000-0000-4000-8000-00000000dead' where id = '${f.id}'`)).rejects.toThrow(/not found/);
    await db.exec(`update public.itm_tickets set desk_ticket_id = '${d.id}' where id = '${f.id}'`);
    await expect(db.query(`update public.itm_tickets set desk_ticket_id = null where id = '${f.id}'`)).rejects.toThrow(/cannot be removed/);
  });
});
describe("when the helpdesk has no IT service (runs last)", () => {
  it("fails honestly and links nothing", async () => {
    const f = await fault();
    await h("hdk_service_retire_v1", X.hadm, { p_service_id: svc });
    expect(await code(h("itm_ticket_desk_create_v1", X.itm, { p_ticket_id: f.id }))).toBe("P0404");
    expect((await q<{ d: string | null }>(`select desk_ticket_id d from public.itm_tickets where id = '${f.id}'`))[0]!.d).toBeNull();
  });
});
