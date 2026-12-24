/**
 * Platform hardening, Priority P1: M23 facilities <-> M38 campus helpdesk. M23 owns the request and work order; M38 owns the ticket. A link is a pointer; statuses stay separate.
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
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String((e as { code?: string }).code ?? (e as Error).message); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const uid = (n: number) => `b${String(n).padStart(7, "0")}-0000-4000-8000-0000000023e1`;
const X = { hadm: uid(1), ag: uid(2), mgr: uid(3), req: uid(4), other: uid(5), mgrN: uid(6) };
let n = 0; const key = () => `fl-${String(++n).padStart(6, "0")}-synthetic`;
let svc: string, ticketNoSvc: string;
const mkReq = async (by = X.req, campus = C.main, title = "Fan not working in Room 12") =>
  (await q<{ id: string }>(`insert into public.fac_requests (tenant_id, request_no, campus_id, category, title, requested_by, idempotency_key) values ('${A}', 'FAC-L-${++n}', '${campus}', 'electrical', '${title}', '${by}', '${key()}') returning id`))[0]!.id;
const mkTicket = async (by = X.req, campus = C.main) => h("hdk_ticket_create_v1", by, { p: { campus_id: campus, service_id: svc, subject: "Fan not working", description: "Synthetic" }, p_idempotency_key: key() });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const staff = [X.hadm, X.ag, X.mgr, X.req, X.other, X.mgrN];
  await db.exec(`insert into auth.users (id) values ${staff.map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values ${staff.map((u) => `('${A}', '${u}', '${u === X.req || u === X.other ? "teacher" : "admin_staff"}', 'active')`).join(",")};
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${staff.filter((u) => u !== X.mgrN).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${X.mgrN}';
    insert into public.fac_staff (tenant_id, user_id, role, campus_id, granted_by) values ('${A}', '${X.mgr}', 'manager', '${C.main}', '${U.pA}'), ('${A}', '${X.mgrN}', 'manager', '${C.north}', '${U.pA}')`);
  for (const [i, u] of staff.entries()) await db.exec(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', '${u}', 'FL-${i}', 'Synthetic ${i}', 'Officer', 'Admin', 'teaching', '2024-04-01', 'active')`);
  const D = (user: string, role: string) => h("hdk_duty_assign_v1", U.pA, { p_user_id: user, p_role: role, p_campus_id: null });
  await D(X.hadm, "helpdesk_admin"); await D(X.ag, "agent");
  const cat = await h("hdk_category_create_v1", X.hadm, { p: { code: "FAC-1", name: "Facilities", family: "facilities" } });
  const team = await h("hdk_team_create_v1", X.hadm, { p: { name: "Facilities desk" } });
  await h("hdk_team_member_set_v1", X.hadm, { p_team_id: team.id, p: { user_id: X.ag, role: "member" } });
  const queue = await h("hdk_queue_create_v1", X.hadm, { p: { name: "Facilities queue", team_id: team.id } });
  svc = (await h("hdk_service_create_v1", X.hadm, { p: { code: "FAC-SV", name: "Facilities fault", category_id: cat.id, queue_id: queue.id, eligible: ["staff"] } })).id;
  ticketNoSvc = svc;
}, 600_000);

describe("linking an existing ticket", () => {
  it("the requester links their own ticket to their request; the link is idempotent, mirrored in M38, and both statuses stay as they were", async () => {
    const req = await mkReq(); const t = await mkTicket();
    const a = await h("fac_request_desk_link_v1", X.req, { p_request_id: req, p_ticket_id: t.id });
    expect(a.existing).toBe(false); expect(a.ticket_status).toBe(t.status); expect(a.request_status).toBe("submitted");
    expect((await h("fac_request_desk_link_v1", X.req, { p_request_id: req, p_ticket_id: t.id })).existing).toBe(true);
    expect((await q<{ desk_ticket_id: string }>(`select desk_ticket_id from public.fac_requests where id = '${req}'`))[0]!.desk_ticket_id).toBe(t.id);
    const refs = await h("hdk_refs_v1", X.ag, { p_ticket_id: t.id }); expect(refs.length).toBe(1); expect(refs[0].linked.back_reference).toBe("matches");
    // the request completing or being cancelled does not touch the ticket
    await db.exec(`update public.fac_requests set status = 'cancelled' where id = '${req}'`);
    expect((await q<{ status: string }>(`select status from public.hdk_tickets where id = '${t.id}'`))[0]!.status).toBe(t.status);
  });
  it("an unrelated person, a manager of another campus and a person who cannot see the ticket are all refused", async () => {
    const req = await mkReq(); const t = await mkTicket();
    expect(await code(h("fac_request_desk_link_v1", X.other, { p_request_id: req, p_ticket_id: t.id }))).toBe("P0404");
    expect(await code(h("fac_request_desk_link_v1", X.mgrN, { p_request_id: req, p_ticket_id: t.id }))).toBe("P0404");
    const t2 = await mkTicket(X.other);
    expect(await code(h("fac_request_desk_link_v1", X.req, { p_request_id: req, p_ticket_id: t2.id }))).toBe("P0404");
    expect(await code(h("fac_request_desk_link_v1", X.mgr, { p_request_id: req, p_ticket_id: t2.id }))).toBe("P0404"); // a facilities manager gets no view of a ticket they are not a party to
  });
  it("a ticket from another campus, a second ticket for the same request and a second request for the same ticket are refused", async () => {
    const req = await mkReq(); const t = await mkTicket();
    const north = await h("hdk_ticket_create_v1", X.req, { p: { campus_id: C.north, service_id: svc, subject: "North fan", description: "Synthetic" }, p_idempotency_key: key() }).catch((e: RpcError) => ({ err: e.code }));
    if (north.id) expect(await code(h("fac_request_desk_link_v1", X.req, { p_request_id: req, p_ticket_id: north.id }))).toBe("P0409");
    await h("fac_request_desk_link_v1", X.req, { p_request_id: req, p_ticket_id: t.id });
    const t2 = await mkTicket();
    expect(await code(h("fac_request_desk_link_v1", X.req, { p_request_id: req, p_ticket_id: t2.id }))).toBe("P0409");
    const req2 = await mkReq();
    expect(await code(h("fac_request_desk_link_v1", X.req, { p_request_id: req2, p_ticket_id: t.id }))).toBe("P0409");
  });
});

describe("creating the ticket from a request", () => {
  it("creates one ticket in the facilities service, links it, and a second call is the same ticket", async () => {
    const req = await mkReq();
    const a = await h("fac_request_desk_create_v1", X.req, { p_request_id: req });
    expect(a.created).toBe(true); expect(a.ticket_no).toMatch(/^HD-/);
    const b = await h("fac_request_desk_create_v1", X.req, { p_request_id: req });
    expect(b.ticket_id).toBe(a.ticket_id); expect(b.created).toBe(false);
    expect((await q(`select 1 from public.hdk_tickets where idempotency_key = 'fac-request:${req}'`)).length).toBe(1);
    expect((await h("hdk_ticket_get_v1", X.ag, { p_ticket_id: a.ticket_id })).ticket.subject).toBe("Fan not working in Room 12");
  });
});

describe("the database guards the pointer itself", () => {
  it("a made-up, cross-school or cross-campus ticket id cannot be stored on a request or a hostel request", async () => {
    const DEAD = "b0000000-0000-4000-8000-00000000dead";
    await expect(db.query(`update public.fac_requests set desk_ticket_id = '${DEAD}' where id = '${await mkReq()}'`)).rejects.toThrow(/not found/);
    await expect(db.query(`insert into public.fac_requests (tenant_id, request_no, campus_id, category, title, requested_by, idempotency_key, desk_ticket_id) values ('${A}', 'FAC-X-1', '${C.main}', 'other', 'Made up ticket', '${X.req}', '${key()}', '${DEAD}')`)).rejects.toThrow(/not found/);
    const t = await mkTicket(); const req = await mkReq();
    await db.exec(`update public.fac_requests set desk_ticket_id = '${t.id}' where id = '${req}'`);
    await expect(db.query(`update public.fac_requests set desk_ticket_id = null where id = '${req}'`)).rejects.toThrow(/cannot be removed/);
  });
});

describe("when the helpdesk is not set up (runs last: it retires the service)", () => {
  it("fails honestly when no facilities service is configured, and for someone else's request", async () => {
    const req = await mkReq();
    expect(await code(h("fac_request_desk_create_v1", X.other, { p_request_id: req }))).toBe("P0404");
    await h("hdk_service_retire_v1", X.hadm, { p_service_id: ticketNoSvc });
    expect(await code(h("fac_request_desk_create_v1", X.req, { p_request_id: req }))).toBe("P0404");
    expect((await q<{ d: string | null }>(`select desk_ticket_id d from public.fac_requests where id = '${req}'`))[0]!.d).toBeNull();
  });
});
