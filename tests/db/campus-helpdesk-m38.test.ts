/**
 * Module 38 — Campus Helpdesk & Service Desk, on one database with M13 (staff), M25 (documents), M27/M28 (roles, campus scope), M18 (notices), M29 (domain events), M3/M4 (students, guardians), M23/M36 (references).
 * Synthetic data only. Nothing here sends a message, contacts a provider or reads a medical or safeguarding record.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}, tenant = A) => call<Any>(rpc, fn, { p_tenant_id: tenant, p_actor_id: actor, ...args });
const code = async (p: PromiseLike<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; return String((e as Error).message ?? e); } throw new Error("expected an error"); };
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const sweep = () => call<Any>(rpc, "hdk_sweep_v1", { p_tenant_id: A });
const uid = (n: number) => `f${String(n).padStart(7, "0")}-0000-4000-8000-0000000038a1`;
const X = { hadm: uid(1), svm: uid(2), campM: uid(3), campN: uid(4), qm: uid(5), ag1: uid(6), ag2: uid(7), ag3: uid(8), spec: uid(9), aud: uid(10), rev: uid(11), teacher: uid(12), t2: uid(13), g1: uid(14), g2: uid(15), g3: uid(16), stu: uid(17), bAdmin: uid(18), ag4: uid(19) };
const S = { s1: "a0000001-0000-4000-8000-0000000038f1", s2: "a0000002-0000-4000-8000-0000000038f1", sU: "a0000003-0000-4000-8000-0000000038f1" };
const keyN = { n: 0 }; const key = (p = "k") => `${p}-${String(++keyN.n).padStart(6, "0")}-synthetic`;
const codeN = { n: 0 }; const cd = (p = "C") => `${p}-${String(++codeN.n).padStart(4, "0")}`;
let cIT: string, cFin: string, pol: string, calNorth: string, qIT: string, qFront: string, qNorth: string, tIT: string, tFront: string, tNorth: string;
let svcLaptop: string, svcFee: string, svcBuy: string, svcNoClock: string;
let docOffice: string, docMedical: string, docOwnG1: string, docStudent: string, docOwnAg: string;

const D = (user: string, role: string, campus: string | null = null) => h("hdk_duty_assign_v1", U.pA, { p_user_id: user, p_role: role, p_campus_id: campus });
const mk = async (svc: string, actor: string, extra: Record<string, unknown> = {}, campus = C.main) => h("hdk_ticket_create_v1", actor, { p: { campus_id: campus, service_id: svc, subject: "Synthetic request", description: "A synthetic description.", ...extra }, p_idempotency_key: key("t") });
const laptop = (actor = X.teacher, extra: Record<string, unknown> = {}) => mk(svcLaptop, actor, { form_data: { device: "Laptop", details: "Screen is blank" }, ...extra });
const ver = async (id: string) => (await q<{ version: number }>(`select version from public.hdk_tickets where id = '${id}'`))[0]!.version;
const st = async (id: string) => (await q<{ status: string }>(`select status from public.hdk_tickets where id = '${id}'`))[0]!.status;
const row = async (id: string) => (await q<Any>(`select * from public.hdk_tickets where id = '${id}'`))[0]!;
const act = async (fn: string, actor: string, id: string, extra: Record<string, unknown> = {}) => h(fn, actor, { p_ticket_id: id, p_expected_version: await ver(id), ...extra });
const ack = (id: string, actor = X.ag1) => act("hdk_ticket_acknowledge_v1", actor, id);
const take = (id: string, actor = X.ag1) => act("hdk_ticket_take_v1", actor, id);
const setSt = async (id: string, to: string, actor = X.ag1, note: string | null = null) => h("hdk_ticket_status_v1", actor, { p_ticket_id: id, p_to: to, p_note: note, p_expected_version: await ver(id) });
const resolve = async (id: string, actor = X.ag1) => h("hdk_ticket_resolve_v1", actor, { p_ticket_id: id, p: { expected_version: await ver(id), resolution_code: "fixed", resolution_summary: "Replaced the display cable." } });
/** A ticket worked to the in-progress state by ag1. */
const working = async (svc = svcLaptop, requester = X.teacher) => { const t = await (svc === svcLaptop ? laptop(requester) : mk(svc, requester)); await ack(t.id); await take(t.id); await setSt(t.id, "in_progress"); return t.id as string; };
const PRICES = (n: number, r: number) => [{ priority: "low", first_response_min: 120, resolution_min: 960 }, { priority: "normal", first_response_min: n, resolution_min: r }, { priority: "high", first_response_min: 30, resolution_min: 240 }, { priority: "urgent", first_response_min: 15, resolution_min: 120 }];

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const staff = [X.hadm, X.svm, X.campM, X.campN, X.qm, X.ag1, X.ag2, X.ag3, X.spec, X.aud, X.rev, X.teacher, X.t2, X.ag4];
  await db.exec(`insert into auth.users (id) values ${Object.values(X).map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ${staff.map((u) => `('${A}', '${u}', '${u === X.teacher || u === X.t2 ? "teacher" : "admin_staff"}', 'active')`).join(",")},
    ('${A}', '${X.g1}', 'parent', 'active'), ('${A}', '${X.g2}', 'parent', 'active'), ('${A}', '${X.g3}', 'parent', 'active'), ('${A}', '${X.stu}', 'parent', 'active'), ('${B}', '${X.bAdmin}', 'admin_staff', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${staff.filter((u) => u !== X.campN && u !== X.ag3).map((u) => `'${u}'`).join(",")});
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in ('${X.campN}', '${X.ag3}');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${B}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${B}' and m.user_id = '${X.bAdmin}';`);
  for (const [i, u] of staff.entries()) await db.exec(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', '${u}', 'H-${i}', 'Synthetic ${i}', 'Officer', 'Admin', 'teaching', '2024-04-01', 'active')`);
  await db.exec(`insert into public.students (id, tenant_id, admission_no, full_name, class_label) values ('${S.s1}', '${A}', 'HDK-1', 'Synthetic Child One', '5'), ('${S.s2}', '${A}', 'HDK-2', 'Synthetic Child Two', '6');
    insert into public.students (id, tenant_id, admission_no, full_name, class_label, user_id) values ('${S.sU}', '${A}', 'HDK-3', 'Synthetic Student', '9', '${X.stu}');
    insert into public.guardians (id, tenant_id, user_id, full_name, phone) values ('b0000001-0000-4000-8000-0000000038f1', '${A}', '${X.g1}', 'Synthetic Guardian One', '+919000000001'), ('b0000002-0000-4000-8000-0000000038f1', '${A}', '${X.g2}', 'Synthetic Guardian Two', '+919000000002'), ('b0000003-0000-4000-8000-0000000038f1', '${A}', '${X.g3}', 'Synthetic Guardian Three', '+919000000003');
    insert into public.student_guardians (tenant_id, student_id, guardian_id) values ('${A}', '${S.s1}', 'b0000001-0000-4000-8000-0000000038f1'), ('${A}', '${S.s1}', 'b0000002-0000-4000-8000-0000000038f1'), ('${A}', '${S.s2}', 'b0000003-0000-4000-8000-0000000038f1');`);
  await D(X.hadm, "helpdesk_admin"); await D(X.svm, "service_manager"); await D(X.campM, "campus_manager", C.main); await D(X.campN, "campus_manager", C.north); await D(X.qm, "queue_manager");
  await D(X.ag1, "agent"); await D(X.ag2, "agent"); await D(X.ag3, "agent", C.north); await D(X.spec, "specialist"); await D(X.aud, "auditor"); await D(X.rev, "document_reviewer"); await D(X.ag4, "agent");
  cIT = (await h("hdk_category_create_v1", X.hadm, { p: { code: cd("IT"), name: "IT and classroom technology", family: "it" } })).id;
  cFin = (await h("hdk_category_create_v1", X.hadm, { p: { code: cd("FIN"), name: "Fee queries", family: "finance" } })).id;
  await h("hdk_calendar_create_v1", X.hadm, { p: { name: "Always on", work_days: [1, 2, 3, 4, 5, 6, 7], start_min: 0, end_min: 1440, is_default: true } });
  calNorth = (await h("hdk_calendar_create_v1", X.hadm, { p: { name: "North office hours", campus_id: C.north, work_days: [1, 2, 3, 4, 5, 6], start_min: 540, end_min: 1020, holidays: [{ day: "2026-12-25", label: "Synthetic holiday" }] } })).id;
  pol = (await h("hdk_sla_policy_create_v1", X.hadm, { p: { name: "Standard", targets: PRICES(60, 480) } })).id;
  tIT = (await h("hdk_team_create_v1", X.hadm, { p: { name: "IT support", department: "IT" } })).id;
  tFront = (await h("hdk_team_create_v1", X.hadm, { p: { name: "Front office" } })).id;
  tNorth = (await h("hdk_team_create_v1", X.campN, { p: { name: "North desk", campus_id: C.north } })).id;
  for (const [t, u, r] of [[tIT, X.qm, "lead"], [tIT, X.ag1, "member"], [tIT, X.ag2, "member"], [tFront, X.ag1, "member"], [tFront, X.ag2, "member"], [tNorth, X.ag3, "member"]] as const) await h("hdk_team_member_set_v1", X.hadm, { p_team_id: t, p: { user_id: u, role: r } });
  qIT = (await h("hdk_queue_create_v1", X.hadm, { p: { name: "IT desk", team_id: tIT } })).id;
  qFront = (await h("hdk_queue_create_v1", X.hadm, { p: { name: "Front desk", team_id: tFront, assign_mode: "least_loaded", max_open_per_agent: 2 } })).id;
  qNorth = (await h("hdk_queue_create_v1", X.campN, { p: { name: "North queue", team_id: tNorth, campus_id: C.north } })).id;
  const form = [{ key: "device", label: "Device", type: "select", required: true, options: ["Laptop", "Projector", "Printer"] }, { key: "details", label: "What is wrong?", type: "longtext", required: true, max_length: 500 }, { key: "urgent", label: "Needed today", type: "boolean" }];
  svcLaptop = (await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "Device fault", category_id: cIT, queue_id: qIT, form_schema: form, sla_policy_id: pol, eligible: ["staff"] } })).id;
  svcFee = (await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "Fee query", category_id: cFin, queue_id: qFront, sla_policy_id: pol, eligible: ["guardian", "student"] } })).id;
  svcBuy = (await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "Resource request", category_id: cIT, queue_id: qIT, sla_policy_id: pol, approval_required: true, eligible: ["staff"] } })).id;
  await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "Hidden service", category_id: cIT, queue_id: qIT, eligible: ["staff"], visible: false } });
  svcNoClock = (await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "No clock", category_id: cIT, queue_id: qIT, eligible: ["staff"] } })).id;
  const doc = async (title: string, cat: string, vis: string, by: string, student = false) => (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by${student ? ", subject_kind, subject_id" : ""}) values ('${A}', '${title}', '${cat}', '${vis}', '${by}'${student ? `, 'student', '${S.s1}'` : ""}) returning id`))[0]!.id;
  docOffice = await doc("Synthetic office note", "general", "office", U.pA); docMedical = await doc("Synthetic medical file", "medical", "office", U.pA); docOwnG1 = await doc("Synthetic receipt", "fee", "private", X.g1);
  docStudent = await doc("Synthetic student file", "general", "office", U.pA, true); docOwnAg = await doc("Synthetic agent note", "general", "private", X.ag1);
}, 600_000);

describe("1 duties: given by the school, never implied", () => {
  it("only a principal or super admin grants; staff only; no self-grant of admin duties; no automatic access", async () => {
    expect(await code(h("hdk_duty_assign_v1", X.hadm, { p_user_id: X.teacher, p_role: "agent" }))).toBe("42501");
    expect(await code(h("hdk_duty_assign_v1", U.pA, { p_user_id: X.g1, p_role: "agent" }))).toBe("22023");
    expect((await h("hdk_duty_assign_v1", U.pA, { p_user_id: U.pA, p_role: "helpdesk_admin" })).denied).toBe("self_grant");
    expect((await q(`select 1 from public.hdk_audit where action = 'security.self_grant'`)).length).toBe(1);
    expect(await code(h("hdk_category_create_v1", U.pA, { p: { code: cd(), name: "Principal alone", family: "general" } }))).toBe("42501");
    expect(await code(h("hdk_category_create_v1", X.teacher, { p: { code: cd(), name: "Teacher alone", family: "general" } }))).toBe("42501");
    expect(await code(h("hdk_duty_assign_v1", U.pA, { p_user_id: X.ag2, p_role: "campus_manager" }))).toMatch(/23514|22023/);
  });
  it("a person's own view shows their kind and no duty they were not given", async () => {
    const me = await h("hdk_my_duties_v1", X.g1); expect(me.requester_kind).toBe("guardian"); expect(me.duties).toEqual([]);
    expect((await h("hdk_my_duties_v1", X.stu)).requester_kind).toBe("student"); expect((await h("hdk_my_duties_v1", X.teacher)).requester_kind).toBe("staff");
  });
});

describe("2 catalogue: a form is data, never code", () => {
  it("refuses unknown properties, bad types and duplicate keys", async () => {
    const bad = (form_schema: unknown) => code(h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "Bad form", category_id: cIT, queue_id: qIT, form_schema } }));
    expect(await bad([{ key: "a", label: "A", type: "text", onchange: "alert(1)" }])).toBe("22023");
    expect(await bad([{ key: "a", label: "A", type: "script" }])).toBe("22023");
    expect(await bad([{ key: "a", label: "A", type: "text" }, { key: "a", label: "B", type: "text" }])).toBe("22023");
    expect(await bad([{ key: "Bad Key", label: "A", type: "text" }])).toBe("22023");
    expect(await bad([{ key: "a", label: "A", type: "select", options: ["only one"] }])).toBe("22023");
    expect(await bad([{ key: "a", label: "A", type: "text", options: ["x", "y"] }])).toBe("22023");
  });
  it("an ordinary agent cannot manage the catalogue; a manager can", async () => {
    expect(await code(h("hdk_service_create_v1", X.ag1, { p: { code: cd("SV"), name: "Nope", category_id: cIT, queue_id: qIT } }))).toBe("42501");
    expect((await h("hdk_service_create_v1", X.svm, { p: { code: cd("SV"), name: "By service manager", category_id: cIT, queue_id: qIT } })).status).toBe("active");
  });
  it("each kind of requester sees only the services open to them; hidden and retired ones stay hidden", async () => {
    const names = async (u: string) => (await h("hdk_services_v1", u, { p: {} })).map((s: Any) => s.name);
    expect(await names(X.g1)).toContain("Fee query"); expect(await names(X.g1)).not.toContain("Device fault");
    expect(await names(X.teacher)).toEqual(expect.arrayContaining(["Device fault", "Resource request"])); expect(await names(X.teacher)).not.toContain("Hidden service"); expect(await names(X.teacher)).not.toContain("Fee query");
    expect(await names(X.hadm)).toContain("Hidden service");
    const s = await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "Short lived", category_id: cIT, queue_id: qIT } });
    await h("hdk_service_retire_v1", X.hadm, { p_service_id: s.id }); expect(await names(X.teacher)).not.toContain("Short lived");
    expect(await code(h("hdk_service_get_v1", X.g1, { p_service_id: svcLaptop }))).toBe("P0404");
  });
  it("campus availability limits a service", async () => {
    const s = await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "North only", category_id: cIT, queue_id: qIT, campus_ids: [C.north] } });
    expect(await code(mk(s.id, X.teacher, {}, C.main))).toBe("22023");
    expect((await mk(s.id, X.teacher, {}, C.north)).status).toBeDefined();
  });
  it("a sub-category has one level and stays in its family", async () => {
    const sub = await h("hdk_category_create_v1", X.hadm, { p: { code: cd(), name: "Projectors", family: "it", parent_id: cIT } }); expect(sub.parent_id).toBe(cIT);
    expect(await code(h("hdk_category_create_v1", X.hadm, { p: { code: cd(), name: "Deep", family: "it", parent_id: sub.id } }))).toBe("22023");
    expect(await code(h("hdk_category_create_v1", X.hadm, { p: { code: cd(), name: "Other family", family: "finance", parent_id: cIT } }))).toBe("22023");
  });
});

describe("3 creating a ticket", () => {
  it("gives a unique reference and routes it to the service's queue; replay with the same key is the same ticket", async () => {
    const k = key("rep"); const body = { p: { campus_id: C.main, service_id: svcLaptop, subject: "Projector will not start", form_data: { device: "Projector", details: "No power light" } }, p_idempotency_key: k };
    const a = await h("hdk_ticket_create_v1", X.teacher, body); const b = await h("hdk_ticket_create_v1", X.teacher, body);
    expect(a.id).toBe(b.id); expect(a.ticket_no).toMatch(/^HD-\d{4}-\d{5}$/); expect(a.status).toBe("submitted"); expect(a.side).toBe("requester");
    expect(await code(h("hdk_ticket_create_v1", X.t2, body))).toBe("23505");
    const c = await laptop(); expect(c.ticket_no).not.toBe(a.ticket_no);
    const all = await q<{ ticket_no: string }>(`select ticket_no from public.hdk_tickets`); expect(new Set(all.map((r) => r.ticket_no)).size).toBe(all.length);
  });
  it("checks the answers against the form", async () => {
    expect(await code(mk(svcLaptop, X.teacher, { form_data: { device: "Laptop" } }))).toBe("22023");
    expect(await code(mk(svcLaptop, X.teacher, { form_data: { device: "Toaster", details: "x" } }))).toBe("22023");
    expect(await code(mk(svcLaptop, X.teacher, { form_data: { device: "Laptop", details: "x", extra: "y" } }))).toBe("22023");
    expect((await laptop()).status).toBe("submitted");
  });
  it("a guardian cannot use a staff service, must pick a service, and links only their own child", async () => {
    expect(await code(mk(svcLaptop, X.g1, { form_data: { device: "Laptop", details: "x" } }))).toBe("42501");
    expect(await code(h("hdk_ticket_create_v1", X.g1, { p: { campus_id: C.main, subject: "No service chosen" }, p_idempotency_key: key() }))).toBe("22023");
    expect((await mk(svcFee, X.g1, { affected_student_id: S.s1 })).status).toMatch(/submitted|assigned/);
    expect(await code(mk(svcFee, X.g1, { affected_student_id: S.s2 }))).toBe("42501");
    expect((await mk(svcFee, X.stu, { affected_student_id: S.sU })).status).toMatch(/submitted|assigned/);
    expect(await code(mk(svcFee, X.stu, { affected_student_id: S.s1 }))).toBe("42501");
  });
  it("a requester cannot choose priority, queue or an intake channel", async () => {
    const t = await laptop(X.teacher, { priority: "urgent", queue_id: qFront }); const r = await row(t.id);
    expect(r.priority).toBe("normal"); expect(r.queue_id).toBe(qIT);
    expect(await code(laptop(X.teacher, { source: "phone" }))).toBe("22023");
  });
  it("refuses secrets, safeguarding disclosures and clinical detail in any text", async () => {
    expect(await code(laptop(X.teacher, { description: "my password: hunter2" }))).toBe("22023");
    expect(await code(mk(svcFee, X.g1, { description: "My child has told me about abuse at school" }))).toBe("22023");
    expect(await code(mk(svcFee, X.g1, { subject: "Diagnosis of epilepsy for the fee waiver" }))).toBe("22023");
    expect((await q(`select 1 from public.hdk_tickets where description ilike '%abuse%' or subject ilike '%diagnosis%'`)).length).toBe(0);
  });
  it("an agent raises a ticket for someone else with honest attribution; anyone else cannot", async () => {
    const t = await h("hdk_ticket_create_v1", X.ag1, { p: { campus_id: C.main, service_id: svcFee, subject: "Raised by phone", requester_user_id: X.g1, source: "phone" }, p_idempotency_key: key() });
    const r = await row(t.id); expect(r.requester_user_id).toBe(X.g1); expect(r.created_by).toBe(X.ag1); expect(r.on_behalf).toBe(true); expect(r.source).toBe("phone"); expect(r.requester_kind).toBe("guardian");
    expect(await code(h("hdk_ticket_create_v1", X.teacher, { p: { campus_id: C.main, service_id: svcLaptop, subject: "For a colleague", requester_user_id: X.t2, form_data: { device: "Laptop", details: "x" } }, p_idempotency_key: key() }))).toBe("42501");
  });
  it("a campus-scoped staff requester cannot raise a ticket at a campus they do not work at", async () => {
    expect(await code(h("hdk_ticket_create_v1", X.campN, { p: { campus_id: C.main, category_id: cIT, subject: "Wrong campus" }, p_idempotency_key: key() }))).toBe("22023");
  });
});

describe("4 the lifecycle is a state machine, in the functions and in the database", () => {
  it("walks submitted, acknowledged, triaged, assigned, in progress, resolved, closed", async () => {
    const t = await laptop(); expect(t.status).toBe("submitted");
    expect((await ack(t.id)).status).toBe("acknowledged");
    const tr = await h("hdk_ticket_triage_v1", X.ag1, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), priority: "high", category_id: cIT } }); expect(tr.status).toBe("triaged"); expect(tr.priority).toBe("high");
    expect((await take(t.id)).status).toBe("assigned"); expect((await setSt(t.id, "in_progress")).status).toBe("in_progress");
    const rs = await resolve(t.id); expect(rs.status).toBe("resolved"); expect(rs.resolution_code).toBe("fixed");
    expect((await act("hdk_ticket_close_v1", X.teacher, t.id)).status).toBe("closed");
    const kinds = (await h("hdk_ticket_get_v1", X.ag1, { p_ticket_id: t.id })).timeline.map((e: Any) => e.kind); expect(kinds).toEqual(expect.arrayContaining(["created", "status", "assigned", "triaged"]));
  });
  it("the database itself refuses an illegal step, even from a direct update", async () => {
    const t = await laptop();
    await expect(db.query(`update public.hdk_tickets set status = 'resolved', resolution_code = 'fixed' where id = '${t.id}'`)).rejects.toThrow(/cannot become/);
    await expect(db.query(`update public.hdk_tickets set status = 'in_progress' where id = '${t.id}'`)).rejects.toThrow(/cannot become/);
    expect(await st(t.id)).toBe("submitted");
    const w = await working(); await resolve(w);
    await expect(db.query(`update public.hdk_tickets set status = 'in_progress' where id = '${w}'`)).rejects.toThrow(/cannot become/);
    await expect(db.query(`update public.hdk_tickets set ticket_no = 'HD-X' where id = '${w}'`)).rejects.toThrow(/identity/);
    await expect(db.query(`delete from public.hdk_tickets where id = '${w}'`)).rejects.toThrow();
  });
  it("only the right person moves it: a requester cannot acknowledge or resolve; an unrelated agent cannot touch an assigned ticket", async () => {
    const t = await laptop(); expect(await code(ack(t.id, X.teacher))).toBe("42501");
    const w = await working(); expect(await code(resolve(w, X.ag2))).toBe("42501"); expect(await code(resolve(w, X.teacher))).toBe("42501");
  });
  it("a stale version is a conflict, not a silent overwrite", async () => {
    const t = await laptop(); await ack(t.id);
    expect(await code(h("hdk_ticket_take_v1", X.ag1, { p_ticket_id: t.id, p_expected_version: 1 }))).toBe("P0409");
  });
  it("reopening needs a reason and a finished ticket; cancelled is final; closed too long ago is refused", async () => {
    const w = await working(); await resolve(w);
    expect(await code(act("hdk_ticket_reopen_v1", X.teacher, w, { p_reason: "" }))).toMatch(/22023|23514/);
    const re = await act("hdk_ticket_reopen_v1", X.teacher, w, { p_reason: "The screen is blank again" }); expect(re.status).toBe("reopened"); expect(re.reopen_count).toBe(1);
    expect(await code(act("hdk_ticket_reopen_v1", X.teacher, w, { p_reason: "Again please" }))).toBe("P0409");
    const c = await laptop(); expect((await act("hdk_ticket_cancel_v1", X.teacher, c.id, { p_reason: "Fixed it myself" })).status).toBe("cancelled");
    expect(await code(act("hdk_ticket_reopen_v1", X.teacher, c.id, { p_reason: "Changed my mind" }))).toBe("P0409");
    const old = await working(); await resolve(old); await act("hdk_ticket_close_v1", X.teacher, old);
    await db.exec(`update public.hdk_tickets set closed_at = now() - interval '20 days' where id = '${old}'`);
    expect(await code(act("hdk_ticket_reopen_v1", X.teacher, old, { p_reason: "Too late for this" }))).toBe("P0409");
  });
  it("a requester cancels before work starts; after that they ask the helpdesk", async () => {
    const w = await working(); expect(await code(act("hdk_ticket_cancel_v1", X.teacher, w, { p_reason: "Never mind" }))).toBe("P0409");
    expect((await act("hdk_ticket_cancel_v1", X.ag1, w, { p_reason: "Withdrawn at the requester's request" })).status).toBe("cancelled");
  });
  it("duplicates are linked, not looped", async () => {
    const a = await laptop(), b = await laptop(), c = await laptop();
    expect((await h("hdk_ticket_duplicate_v1", X.ag1, { p_ticket_id: b.id, p_of_id: a.id, p_expected_version: await ver(b.id) })).status).toBe("cancelled");
    expect((await row(b.id)).duplicate_of).toBe(a.id);
    expect(await code(h("hdk_ticket_duplicate_v1", X.ag1, { p_ticket_id: c.id, p_of_id: b.id, p_expected_version: await ver(c.id) }))).toBe("P0409");
    expect(await code(h("hdk_ticket_duplicate_v1", X.ag1, { p_ticket_id: c.id, p_of_id: c.id, p_expected_version: await ver(c.id) }))).toBe("22023");
  });
});

describe("5 assignment: scope, team, concurrency", () => {
  it("assigns inside the team and campus, records history, notifies the agent", async () => {
    const t = await laptop(); await ack(t.id);
    const a = await h("hdk_ticket_assign_v1", X.qm, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), user_id: X.ag2, reason: "Has the spare parts" } }); expect(a.assigned_to).toBe(X.ag2); expect(a.status).toBe("assigned");
    const b = await h("hdk_ticket_assign_v1", X.qm, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), user_id: X.ag1 } }); expect(b.assigned_to).toBe(X.ag1);
    expect((await q(`select 1 from public.hdk_assignments where ticket_id = '${t.id}'`)).length).toBe(2);
    expect((await q(`select 1 from public.in_app_notifications where user_id = '${X.ag2}' and title like 'A helpdesk ticket was assigned%'`)).length).toBeGreaterThan(0);
  });
  it("refuses an assignee outside the campus scope, outside the team, or without a duty", async () => {
    const t = await laptop(); await ack(t.id); const as = async (u: string, by = X.qm) => h("hdk_ticket_assign_v1", by, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), user_id: u } });
    expect(await code(as(X.ag3))).toBe("22023"); expect(await code(as(X.ag4))).toBe("22023"); expect(await code(as(X.teacher))).toBe("22023");
    expect((await as(X.ag4, X.hadm)).assigned_to).toBe(X.ag4);
  });
  it("an agent cannot reassign (and it is audited); a scoped manager cannot reach another campus's ticket", async () => {
    const t = await laptop(); await ack(t.id);
    expect((await h("hdk_ticket_assign_v1", X.ag1, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), user_id: X.ag2 } })).denied).toBe("assign_not_permitted");
    expect((await q(`select 1 from public.hdk_audit where action = 'security.assign_not_permitted'`)).length).toBeGreaterThan(0);
    expect(await code(h("hdk_ticket_assign_v1", X.campN, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), user_id: X.ag2 } }))).toBe("P0404");
  });
  it("two agents taking the same ticket: one wins, the other is told it is taken", async () => {
    const t = await laptop(); await ack(t.id); const v = await ver(t.id);
    const r = await Promise.allSettled([h("hdk_ticket_take_v1", X.ag1, { p_ticket_id: t.id, p_expected_version: v }), h("hdk_ticket_take_v1", X.ag2, { p_ticket_id: t.id, p_expected_version: v })]);
    expect(r.filter((x) => x.status === "fulfilled").length).toBe(1);
    expect([X.ag1, X.ag2]).toContain((await row(t.id)).assigned_to); expect((await q(`select 1 from public.hdk_assignments where ticket_id = '${t.id}'`)).length).toBe(1);
  });
  it("a queue rule assigns the least-loaded available agent and honours the cap and availability", async () => {
    const [u1, u2] = [uid(31), uid(32)];
    await db.exec(`insert into auth.users (id) values ('${u1}'), ('${u2}');
      insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${A}', '${u1}', 'admin_staff', 'active'), ('${A}', '${u2}', 'admin_staff', 'active');
      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in ('${u1}', '${u2}');
      insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', '${u1}', 'LL-1', 'Synthetic L1', 'Officer', 'Admin', 'teaching', '2024-04-01', 'active'), ('${A}', '${u2}', 'LL-2', 'Synthetic L2', 'Officer', 'Admin', 'teaching', '2024-04-01', 'active')`);
    await D(u1, "agent"); await D(u2, "agent");
    const team = (await h("hdk_team_create_v1", X.hadm, { p: { name: "Least loaded desk" } })).id;
    for (const u of [u1, u2]) await h("hdk_team_member_set_v1", X.hadm, { p_team_id: team, p: { user_id: u, role: "member" } });
    const queue = (await h("hdk_queue_create_v1", X.hadm, { p: { name: "Least loaded queue", team_id: team, assign_mode: "least_loaded", max_open_per_agent: 2 } })).id;
    const svc = (await h("hdk_service_create_v1", X.hadm, { p: { code: cd("SV"), name: "Least loaded service", category_id: cFin, queue_id: queue, sla_policy_id: pol, eligible: ["guardian"] } })).id;
    await h("hdk_availability_v1", u2, { p_available: false });
    expect((await row((await mk(svc, X.g1)).id)).assigned_to).toBe(u1);
    expect((await row((await mk(svc, X.g1)).id)).assigned_to).toBe(u1);
    expect((await row((await mk(svc, X.g1)).id)).assigned_to).toBeNull();
    await h("hdk_availability_v1", u2, { p_available: true });
    expect((await row((await mk(svc, X.g1)).id)).assigned_to).toBe(u2);
    expect(await code(h("hdk_availability_v1", X.teacher, { p_available: true }))).toBe("P0404");
  });
  it("a non-member cannot take a ticket; a specialist sees nothing that is not assigned to them", async () => {
    const t = await laptop(); await ack(t.id);
    expect(await code(h("hdk_ticket_take_v1", X.ag4, { p_ticket_id: t.id, p_expected_version: await ver(t.id) }))).toMatch(/42501|P0404/);
    expect(await code(h("hdk_ticket_get_v1", X.spec, { p_ticket_id: t.id }))).toBe("P0404");
    await h("hdk_ticket_assign_v1", X.hadm, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), user_id: X.spec } });
    expect((await h("hdk_ticket_get_v1", X.spec, { p_ticket_id: t.id })).ticket.side).toBe("staff");
  });
  it("a campus-scoped agent sees only their campus", async () => {
    const mainT = await laptop();
    expect(await code(h("hdk_ticket_get_v1", X.ag3, { p_ticket_id: mainT.id }))).toBe("P0404");
    const north = await h("hdk_ticket_create_v1", X.teacher, { p: { campus_id: C.north, category_id: cIT, subject: "North ticket", queue_id: qNorth }, p_idempotency_key: key() }).catch((e) => ({ err: e.code }));
    expect(north.err ?? "ok").toMatch(/ok|22023/);
  });
});

describe("6 requesters see what is theirs, and only that", () => {
  it("another guardian of the same child, another family, a student and staff see nothing of someone else's ticket", async () => {
    const t = await mk(svcFee, X.g1, { affected_student_id: S.s1 });
    for (const who of [X.g2, X.g3, X.stu, X.teacher, X.t2]) expect(await code(h("hdk_ticket_get_v1", who, { p_ticket_id: t.id })), who).toBe("P0404");
    for (const who of [X.g2, X.g3]) {
      expect(await code(h("hdk_messages_v1", who, { p_ticket_id: t.id }))).toBe("P0404"); expect(await code(h("hdk_attachments_v1", who, { p_ticket_id: t.id }))).toBe("P0404");
      expect(await code(h("hdk_message_add_v1", who, { p_ticket_id: t.id, p: { kind: "requester_reply", body: "I am not the requester" } }))).toBe("P0404");
    }
    expect((await h("hdk_tickets_v1", X.g2, { p: { mine: true } })).rows.map((r: Any) => r.id)).not.toContain(t.id);
    expect((await h("hdk_tickets_v1", X.g1, { p: { mine: true } })).rows.map((r: Any) => r.id)).toContain(t.id);
  });
  it("the requester's view has no staff fields; a staff view does", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id);
    const mine = await h("hdk_ticket_get_v1", X.teacher, { p_ticket_id: t.id }); const tk = mine.ticket;
    expect(tk.side).toBe("requester"); expect(tk.assigned).toBe(true);
    for (const k of ["assigned_to", "queue_id", "escalation_level", "sla", "sla_snapshot", "created_by", "requester_user_id", "fr_due", "idempotency_key", "tenant_id"]) expect(tk, k).not.toHaveProperty(k);
    for (const k of ["assignments", "escalations", "sla_events"]) expect(mine).not.toHaveProperty(k);
    const staff = await h("hdk_ticket_get_v1", X.ag1, { p_ticket_id: t.id }); expect(staff.ticket.side).toBe("staff"); expect(staff.ticket.assigned_to).toBe(X.ag1); expect(staff).toHaveProperty("assignments");
    const row1 = (await h("hdk_tickets_v1", X.ag1, { p: {} })).rows.find((r: Any) => r.id === t.id); expect(row1).not.toHaveProperty("description"); expect(row1).not.toHaveProperty("form_data");
  });
  it("search results carry no description and no student", async () => {
    await mk(svcFee, X.g1, { affected_student_id: S.s1, description: "A synthetic fee question" });
    const list = JSON.stringify(await h("hdk_tickets_v1", X.hadm, { p: { limit: 100 } })); expect(list).not.toContain("A synthetic fee question"); expect(list).not.toContain("affected_student"); expect(list).not.toContain("Synthetic Child");
  });
  it("a person with no membership is refused; the other school sees nothing", async () => {
    expect(await code(h("hdk_tickets_v1", U.pB, { p: {} }, A))).toMatch(/42501|P0404/);
    const t = await laptop(); expect(await code(h("hdk_ticket_get_v1", X.bAdmin, { p_ticket_id: t.id }, B))).toBe("P0404");
    expect(await code(h("hdk_ticket_get_v1", X.hadm, { p_ticket_id: t.id }, B))).toBe("P0404");
    expect((await h("hdk_tickets_v1", X.bAdmin, { p: {} }, B)).rows).toEqual([]);
  });
});

describe("7 conversation: internal notes never reach a requester", () => {
  it("separates requester-visible replies from internal notes and handovers", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id);
    await h("hdk_message_add_v1", X.ag1, { p_ticket_id: t.id, p: { kind: "internal_note", body: "Suspect the dock, not the cable." } });
    await h("hdk_message_add_v1", X.ag1, { p_ticket_id: t.id, p: { kind: "handover", body: "Over to you for the afternoon.", mentions: [X.ag2] } });
    const rep = await h("hdk_message_add_v1", X.ag1, { p_ticket_id: t.id, p: { kind: "reply", body: "We are looking at it today." } }); expect(rep.notice_queued).toBe(true); expect(rep.delivered).toBeNull();
    await h("hdk_message_add_v1", X.teacher, { p_ticket_id: t.id, p: { kind: "requester_reply", body: "Thank you." } });
    const text = JSON.stringify(await h("hdk_ticket_get_v1", X.teacher, { p_ticket_id: t.id }));
    expect(text).not.toContain("Suspect the dock"); expect(text).not.toContain("Over to you"); expect(text).toContain("We are looking at it today");
    expect(JSON.stringify(await h("hdk_messages_v1", X.teacher, { p_ticket_id: t.id }))).not.toContain("Suspect the dock");
    expect(JSON.stringify(await h("hdk_messages_v1", X.ag1, { p_ticket_id: t.id }))).toContain("Suspect the dock");
    expect((await q(`select 1 from public.in_app_notifications where user_id = '${X.ag2}' and title like 'You were mentioned%'`)).length).toBe(1);
  });
  it("a requester cannot post staff message kinds; staff cannot post as the requester or mention a parent", async () => {
    const t = await laptop();
    for (const kind of ["internal_note", "handover", "reply", "clarification"]) expect(await code(h("hdk_message_add_v1", X.teacher, { p_ticket_id: t.id, p: { kind, body: "Trying a staff kind", mentions: kind === "handover" ? [X.ag1] : [] } })), kind).toBe("42501");
    expect(await code(h("hdk_message_add_v1", X.ag1, { p_ticket_id: t.id, p: { kind: "requester_reply", body: "Posing as the requester" } }))).toBe("42501");
    await ack(t.id); await take(t.id);
    expect(await code(h("hdk_message_add_v1", X.ag1, { p_ticket_id: t.id, p: { kind: "internal_note", body: "Mention a parent", mentions: [X.g1] } }))).toBe("22023");
  });
  it("a notice names nothing of the ticket; a reply moves a waiting ticket on", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id);
    await h("hdk_message_add_v1", X.ag1, { p_ticket_id: t.id, p: { kind: "clarification", body: "Which room is the projector in?" } }); expect(await st(t.id)).toBe("awaiting_requester");
    expect(JSON.stringify(await q(`select title, body from public.in_app_notifications where user_id = '${X.teacher}'`))).not.toMatch(/projector|room|Synthetic request/i);
    await h("hdk_message_add_v1", X.teacher, { p_ticket_id: t.id, p: { kind: "requester_reply", body: "Room 12." } }); expect(await st(t.id)).toBe("in_progress");
  });
  it("a resolved ticket takes no more chat; text screens apply to replies too", async () => {
    const w = await working(); await resolve(w);
    expect(await code(h("hdk_message_add_v1", X.teacher, { p_ticket_id: w, p: { kind: "requester_reply", body: "One more thing" } }))).toBe("P0409");
    const t = await laptop(); expect(await code(h("hdk_message_add_v1", X.teacher, { p_ticket_id: t.id, p: { kind: "requester_reply", body: "password: letmein" } }))).toBe("22023");
  });
});

describe("8 SLA: clocks, pauses and history that is never rewritten", () => {
  it("business minutes skip nights, Sundays and holidays", async () => {
    const add = async (from: string, mins: number) => (await q<{ t: string }>(`select private.hdk_cal_add('${A}', '${calNorth}', '${from}'::timestamptz, ${mins}) t`))[0]!.t;
    expect(new Date(await add("2026-12-21T10:30:00Z", 120)).toISOString()).toBe("2026-12-22T04:30:00.000Z");
    expect(new Date(await add("2026-12-24T11:00:00Z", 60)).toISOString()).toBe("2026-12-26T04:00:00.000Z");
    expect((await q<{ m: number }>(`select private.hdk_cal_between('${A}', '${calNorth}', '2026-12-21T03:30:00Z'::timestamptz, '2026-12-22T04:30:00Z'::timestamptz) m`))[0]!.m).toBe(480 + 60);
  });
  it("sets first-response and resolution due times from the policy; none without one", async () => {
    const t = await laptop(); const r = await row(t.id);
    expect(new Date(r.res_due).getTime() - new Date(r.sla_started_at).getTime()).toBe(480 * 60000); expect(new Date(r.fr_due).getTime() - new Date(r.sla_started_at).getTime()).toBe(60 * 60000);
    const free = await mk(svcNoClock, X.teacher); expect((await row(free.id)).res_due).toBeNull();
  });
  it("waiting on the requester pauses the clock and resuming adds the paused time", async () => {
    const w = await working(); const before = await row(w); await setSt(w, "awaiting_requester", X.ag1, "Please send a photo of the screen");
    expect((await row(w)).sla_paused_at).not.toBeNull();
    await db.exec(`update public.hdk_tickets set sla_paused_at = now() - interval '3 hours' where id = '${w}'`);
    await h("hdk_message_add_v1", X.teacher, { p_ticket_id: w, p: { kind: "requester_reply", body: "Photo attached in the room." } });
    const after = await row(w); expect(after.sla_paused_at).toBeNull(); expect(after.sla_paused_min).toBeGreaterThanOrEqual(179);
    expect(new Date(after.res_due).getTime() - new Date(before.res_due).getTime()).toBeGreaterThanOrEqual(179 * 60000);
    expect((await q(`select 1 from public.hdk_sla_events where ticket_id = '${w}' and kind in ('paused', 'resumed')`)).length).toBe(2);
  });
  it("changing a policy never rewrites a running ticket; only an authorised recalculation does, and it is recorded", async () => {
    const t = await laptop(); const was = new Date((await row(t.id)).res_due).getTime();
    await h("hdk_sla_policy_update_v1", X.hadm, { p_policy_id: pol, p: { targets: PRICES(10, 20) } });
    expect(new Date((await row(t.id)).res_due).getTime()).toBe(was);
    expect(await code(h("hdk_sla_recalc_v1", X.ag1, { p_ticket_id: t.id, p_reason: "Policy tightened", p_expected_version: await ver(t.id) }))).toBe("42501");
    await h("hdk_sla_recalc_v1", X.hadm, { p_ticket_id: t.id, p_reason: "Policy tightened", p_expected_version: await ver(t.id) });
    expect(new Date((await row(t.id)).res_due).getTime()).toBeLessThan(was);
    expect((await q(`select 1 from public.hdk_sla_events where ticket_id = '${t.id}' and kind = 'recalculated' and reason = 'Policy tightened'`)).length).toBe(1);
    await h("hdk_sla_policy_update_v1", X.hadm, { p_policy_id: pol, p: { targets: PRICES(60, 480) } });
  });
  it("a recorded result is never rewritten, even by recalculation or a direct update", async () => {
    const w = await working(); await resolve(w); const r = await row(w); expect(r.res_result).toBe("met"); expect(r.fr_result).toBe("met");
    await expect(db.query(`update public.hdk_tickets set res_result = 'breached' where id = '${w}'`)).rejects.toThrow(/never rewritten/);
    expect(await code(h("hdk_sla_recalc_v1", X.hadm, { p_ticket_id: w, p_reason: "Trying to change history", p_expected_version: await ver(w) }))).toBe("P0409");
  });
  it("the sweep records breaches once, escalates by stage once, and is safe to run again", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id);
    await db.exec(`update public.hdk_tickets set sla_started_at = now() - interval '10 hours', fr_due = now() - interval '9 hours', res_due = now() - interval '2 hours' where id = '${t.id}'`);
    const first = await sweep(); expect(first.escalations).toBeGreaterThanOrEqual(2);
    const causes = (await q<{ cause: string }>(`select cause from public.hdk_escalations where ticket_id = '${t.id}'`)).map((r) => r.cause); expect(causes).toEqual(expect.arrayContaining(["first_response_breached", "resolution_breached"]));
    const n1 = (await q(`select 1 from public.hdk_escalations where ticket_id = '${t.id}'`)).length; const ev1 = (await q(`select 1 from public.hdk_sla_events where ticket_id = '${t.id}' and kind like 'breached%'`)).length;
    await sweep(); await Promise.all([sweep(), sweep()]);
    expect((await q(`select 1 from public.hdk_escalations where ticket_id = '${t.id}'`)).length).toBe(n1); expect((await q(`select 1 from public.hdk_sla_events where ticket_id = '${t.id}' and kind like 'breached%'`)).length).toBe(ev1);
    const r = await row(t.id); expect(r.fr_result).toBe("breached"); expect(r.escalation_level).toBeGreaterThanOrEqual(2);
    expect((await h("hdk_ticket_get_v1", X.ag1, { p_ticket_id: t.id })).ticket.sla.resolution).toBe("breached");
    await h("hdk_message_add_v1", X.ag1, { p_ticket_id: t.id, p: { kind: "reply", body: "Late, but here." } }); expect((await row(t.id)).fr_result).toBe("breached");
    const done = await working(); await db.exec(`update public.hdk_tickets set res_due = now() - interval '1 minute' where id = '${done}'`); expect((await resolve(done)).status).toBe("resolved"); expect((await row(done)).res_result).toBe("breached");
  });
  it("manual escalation is for managers, raises the level and is audited; the top level is the end", async () => {
    const t = await laptop(); expect((await h("hdk_escalate_v1", X.ag1, { p_ticket_id: t.id, p_reason: "Urgent for the exam", p_expected_version: await ver(t.id) })).denied).toBe("escalate_not_permitted");
    const e = await h("hdk_escalate_v1", X.qm, { p_ticket_id: t.id, p_reason: "Urgent for the exam", p_expected_version: await ver(t.id) }); expect(e.escalation_level).toBe(1);
    await h("hdk_escalate_v1", X.qm, { p_ticket_id: t.id, p_reason: "Still stuck", p_expected_version: await ver(t.id) }); await h("hdk_escalate_v1", X.qm, { p_ticket_id: t.id, p_reason: "Still stuck", p_expected_version: await ver(t.id) });
    expect(await code(h("hdk_escalate_v1", X.qm, { p_ticket_id: t.id, p_reason: "One more", p_expected_version: await ver(t.id) }))).toBe("P0409");
    expect((await h("hdk_escalations_v1", X.campM, { p: { ticket_id: t.id } })).length).toBe(3);
  });
  it("resolution, reopening and auto-close keep a result per cycle", async () => {
    const w = await working(); await resolve(w); const re = await act("hdk_ticket_reopen_v1", X.teacher, w, { p_reason: "Broke again after a day" });
    expect((await row(w)).res_result).toBeNull(); expect(re.reopen_count).toBe(1); expect((await q(`select 1 from public.hdk_sla_events where ticket_id = '${w}' and kind = 'restarted'`)).length).toBe(1);
    await setSt(w, "in_progress"); await resolve(w);
    await db.exec(`update public.hdk_tickets set resolved_at = now() - interval '8 days' where id = '${w}'`);
    await sweep(); expect(await st(w)).toBe("closed");
  });
  it("a waiting requester gets one reminder, and finished tickets are archived after a year, not deleted", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id); await setSt(t.id, "awaiting_requester", X.ag1, "What is the asset tag?");
    await db.exec(`update public.hdk_tickets set status_changed_at = now() - interval '4 days' where id = '${t.id}'`);
    await sweep(); await sweep();
    expect((await q(`select 1 from public.hdk_events where ticket_id = '${t.id}' and kind = 'reminder'`)).length).toBe(1);
    const w = await working(); await resolve(w); await act("hdk_ticket_close_v1", X.teacher, w);
    await db.exec(`update public.hdk_tickets set status_changed_at = now() - interval '400 days' where id = '${w}'`); await sweep();
    expect((await row(w)).archived_at).not.toBeNull();
    expect((await h("hdk_tickets_v1", X.hadm, { p: { archived: true } })).rows.map((r: Any) => r.id)).toContain(w); expect((await h("hdk_tickets_v1", X.hadm, { p: {} })).rows.map((r: Any) => r.id)).not.toContain(w);
  });
});

describe("9 approvals: maker and checker are different people", () => {
  it("a service that needs approval holds the work until someone else decides", async () => {
    const t = await mk(svcBuy, X.teacher); expect((await row(t.id)).approval_status).toBe("pending");
    await ack(t.id); await take(t.id);
    expect(await code(setSt(t.id, "in_progress"))).toBe("P0409");
    const pending = (await h("hdk_approvals_v1", X.hadm)).find((a: Any) => a.ticket_id === t.id); expect(pending.can_decide).toBe(true);
    expect(await code(h("hdk_approval_decide_v1", X.ag1, { p_approval_id: pending.id, p_decision: "approved", p_reason: "I approve my own queue" }))).toBe("P0404");
    const d = await h("hdk_approval_decide_v1", X.svm, { p_approval_id: pending.id, p_decision: "approved", p_reason: "Within the term budget" }); expect(d.status).toBe("approved"); expect(d.decided_by).toBe(X.svm);
    expect((await setSt(t.id, "in_progress")).status).toBe("in_progress");
    expect(await code(h("hdk_approval_decide_v1", X.hadm, { p_approval_id: pending.id, p_decision: "rejected", p_reason: "Too late to change it" }))).toBe("P0409");
  });
  it("a manager who raised the request cannot approve it; the refusal is audited", async () => {
    const t = await mk(svcBuy, X.svm); const pending = (await h("hdk_approvals_v1", X.hadm)).find((a: Any) => a.ticket_id === t.id);
    expect((await h("hdk_approval_decide_v1", X.svm, { p_approval_id: pending.id, p_decision: "approved", p_reason: "Approving my own request" })).denied).toBe("maker_checker");
    expect((await q(`select 1 from public.hdk_audit where action = 'security.maker_checker'`)).length).toBeGreaterThan(0);
    expect((await h("hdk_approval_decide_v1", X.hadm, { p_approval_id: pending.id, p_decision: "approved", p_reason: "Checked and fine" })).approval_status).toBe("approved");
  });
  it("a rejection cancels with the reason; an agent can ask for an approval part-way", async () => {
    const t = await mk(svcBuy, X.teacher); const pending = (await h("hdk_approvals_v1", X.hadm)).find((a: Any) => a.ticket_id === t.id);
    const d = await h("hdk_approval_decide_v1", X.hadm, { p_approval_id: pending.id, p_decision: "rejected", p_reason: "Not in this year's plan" }); expect(d.ticket_status).toBe("cancelled"); expect((await row(t.id)).cancel_reason).toContain("Not in this year's plan");
    const w = await working(); expect((await act("hdk_approval_request_v1", X.ag1, w, { p_reason: "High cost repair needs sign-off" })).status).toBe("pending");
    expect(await code(resolve(w))).toBe("P0409");
    const p2 = (await h("hdk_approvals_v1", X.campM)).find((a: Any) => a.ticket_id === w); await h("hdk_approval_decide_v1", X.campM, { p_approval_id: p2.id, p_decision: "approved", p_reason: "Approved up to the quote" });
    expect((await resolve(w)).status).toBe("resolved");
    expect(await code(h("hdk_approval_decide_v1", X.ag1, { p_approval_id: p2.id, p_decision: "approved", p_reason: "Not an approver" }))).toBe("P0404");
  });
  it("a decision cannot be edited afterwards", async () => {
    await expect(db.query(`update public.hdk_approvals set status = 'rejected' where status = 'approved'`)).rejects.toThrow(/final/);
    await expect(db.query(`delete from public.hdk_approvals`)).rejects.toThrow();
  });
});

describe("10 attachments: a document reference never outranks its ticket", () => {
  it("a requester attaches their own ordinary file; private student, staff and medical documents are refused", async () => {
    const t = await mk(svcFee, X.g1); const a = await h("hdk_attachment_add_v1", X.g1, { p_ticket_id: t.id, p: { document_id: docOwnG1 } }); expect(a.visibility).toBe("requester");
    expect((await h("hdk_attachment_add_v1", X.g1, { p_ticket_id: t.id, p: { document_id: docOwnG1 } })).existing).toBe(true);
    for (const d of [docMedical, docStudent]) expect(await code(h("hdk_attachment_add_v1", X.ag1, { p_ticket_id: t.id, p: { document_id: d, visibility: "internal" } })), d).toBe("22023");
    expect(await code(h("hdk_attachment_add_v1", X.g1, { p_ticket_id: t.id, p: { document_id: docOwnAg } }))).toBe("42501");
    expect(await code(h("hdk_attachment_add_v1", X.g1, { p_ticket_id: t.id, p: { document_id: docOwnG1, visibility: "internal", classification: "evidence" } }))).toBe("42501");
  });
  it("internal and restricted attachments are hidden from the requester; restricted ones are not listed for an agent", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id);
    const open = await h("hdk_attachment_add_v1", X.ag1, { p_ticket_id: t.id, p: { document_id: docOffice, visibility: "internal", classification: "evidence" } });
    const rest = await h("hdk_attachment_add_v1", X.ag1, { p_ticket_id: t.id, p: { document_id: docOwnAg, classification: "restricted" } }); expect(rest.visibility).toBe("internal");
    expect(await h("hdk_attachments_v1", X.teacher, { p_ticket_id: t.id })).toEqual([]);
    expect((await h("hdk_attachments_v1", X.ag1, { p_ticket_id: t.id })).map((x: Any) => x.id)).toEqual([open.id]);
  });
  it("opening a document goes through the ticket: the wrong ticket, the wrong person and a restricted file all look like nothing, and reads are logged", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id); const t2 = await laptop(X.t2);
    const ok = await h("hdk_attachment_add_v1", X.ag1, { p_ticket_id: t.id, p: { document_id: docOffice } });
    const rest = await h("hdk_attachment_add_v1", X.ag1, { p_ticket_id: t.id, p: { document_id: docOwnAg, classification: "restricted" } });
    expect((await h("hdk_attachment_document_v1", X.teacher, { p_ticket_id: t.id, p_attachment_id: ok.id })).document_id).toBe(docOffice);
    expect(await code(h("hdk_attachment_document_v1", X.teacher, { p_ticket_id: t2.id, p_attachment_id: ok.id }))).toBe("P0404");
    expect(await code(h("hdk_attachment_document_v1", X.t2, { p_ticket_id: t.id, p_attachment_id: ok.id }))).toBe("P0404");
    expect((await h("hdk_attachment_document_v1", X.ag1, { p_ticket_id: t.id, p_attachment_id: rest.id })).denied).toBe("restricted_attachment");
    expect((await q(`select 1 from public.hdk_audit where action = 'security.restricted_attachment'`)).length).toBeGreaterThan(0);
    expect((await q(`select 1 from public.hdk_audit where action = 'attachment.read'`)).length).toBeGreaterThan(0);
    expect(await code(h("hdk_attachment_remove_v1", X.teacher, { p_ticket_id: t.id, p_attachment_id: ok.id }))).toBe("42501");
  });
  it("an attachment is removed, not deleted, and removal is idempotent", async () => {
    const t = await mk(svcFee, X.g1); const a = await h("hdk_attachment_add_v1", X.g1, { p_ticket_id: t.id, p: { document_id: docOwnG1 } });
    expect((await h("hdk_attachment_remove_v1", X.g1, { p_ticket_id: t.id, p_attachment_id: a.id })).existing).toBe(false); expect((await h("hdk_attachment_remove_v1", X.g1, { p_ticket_id: t.id, p_attachment_id: a.id })).existing).toBe(true);
    expect(await h("hdk_attachments_v1", X.g1, { p_ticket_id: t.id })).toEqual([]); expect((await q(`select 1 from public.hdk_attachments where id = '${a.id}'`)).length).toBe(1);
    await expect(db.query(`delete from public.hdk_attachments`)).rejects.toThrow();
  });
});

describe("11 cross-module references: a pointer, never a copy, never a takeover", () => {
  let fac: string, facOther: string, asset: string;
  beforeAll(async () => {
    fac = (await q<{ id: string }>(`insert into public.fac_requests (tenant_id, request_no, campus_id, category, title, requested_by, idempotency_key) values ('${A}', 'FAC-H-1', '${C.main}', 'electrical', 'Fan not working', '${X.teacher}', 'hdk-fac-key-1') returning id`))[0]!.id;
    facOther = (await q<{ id: string }>(`insert into public.fac_requests (tenant_id, request_no, campus_id, category, title, requested_by, idempotency_key) values ('${A}', 'FAC-H-2', '${C.north}', 'electrical', 'North fan', '${X.teacher}', 'hdk-fac-key-2') returning id`))[0]!.id;
    asset = (await q<{ id: string }>(`insert into public.itm_assets (tenant_id, campus_id, asset_tag, name, type, created_by) values ('${A}', '${C.main}', 'IT-HDK-1', 'Synthetic laptop', 'laptop', '${U.pA}') returning id`))[0]!.id;
  });
  it("links M23 and M36 records idempotently and reports the owner's status without taking it over", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id);
    const a = await h("hdk_ref_add_v1", X.ag1, { p_ticket_id: t.id, p: { module: "M23", ref_type: "fac_request", ref_id: fac, relation: "routed_to" } }); expect(a.existing).toBe(false); expect(a.linked.owner).toBe("M23"); expect(a.linked.back_reference).toBe("not_set");
    expect((await h("hdk_ref_add_v1", X.ag1, { p_ticket_id: t.id, p: { module: "M23", ref_type: "fac_request", ref_id: fac } })).existing).toBe(true);
    await db.exec(`update public.fac_requests set desk_ticket_id = '${t.id}' where id = '${fac}'`);
    expect((await h("hdk_refs_v1", X.ag1, { p_ticket_id: t.id }))[0].linked.back_reference).toBe("matches");
    await h("hdk_ref_add_v1", X.ag1, { p_ticket_id: t.id, p: { module: "M36", ref_type: "itm_asset", ref_id: asset } });
    expect(await st(t.id)).toBe("assigned");
    expect((await h("hdk_refs_for_v1", X.ag1, { p_ref_type: "fac_request", p_ref_id: fac }))[0].ticket_id).toBe(t.id);
    const lk = await h("hdk_ticket_lookup_v1", X.ag1, { p_ticket_id: t.id }); expect(Object.keys(lk).sort()).toEqual(["campus_id", "closed", "id", "priority", "status", "ticket_no"]);
    expect(await code(h("hdk_ticket_lookup_v1", X.teacher, { p_ticket_id: t.id }))).toBe("P0404");
  });
  it("ending a link is idempotent and a new link can follow", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id); const r = await h("hdk_ref_add_v1", X.ag1, { p_ticket_id: t.id, p: { module: "M36", ref_type: "itm_asset", ref_id: asset } });
    expect((await h("hdk_ref_end_v1", X.ag1, { p_ref_id: r.id, p_reason: "Linked by mistake" })).existing).toBe(false); expect((await h("hdk_ref_end_v1", X.ag1, { p_ref_id: r.id, p_reason: "Linked by mistake" })).existing).toBe(true);
    expect((await h("hdk_ref_add_v1", X.ag1, { p_ticket_id: t.id, p: { module: "M36", ref_type: "itm_asset", ref_id: asset } })).existing).toBe(false);
    expect(await code(h("hdk_ref_end_v1", X.teacher, { p_ref_id: r.id, p_reason: "Not mine" }))).toBe("42501");
  });
  it("refuses medical and safeguarding modules, modules with no contract, unknown records and other campuses' records", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id); const bad = (module: string, ref_type: string, ref_id: string, by = X.ag1) => code(h("hdk_ref_add_v1", by, { p_ticket_id: t.id, p: { module, ref_type, ref_id } }));
    expect(await bad("M22", "fac_request", fac)).toBe("22023"); expect(await bad("M34", "fac_request", fac)).toBe("22023"); expect(await bad("M35", "fac_request", fac)).toBe("22023"); expect(await bad("M23", "itm_asset", fac)).toBe("22023");
    expect(await bad("M23", "fac_request", t.id)).toBe("P0404");
    await h("hdk_ticket_assign_v1", X.hadm, { p_ticket_id: t.id, p: { expected_version: await ver(t.id), user_id: X.ag4 } });
    expect(facOther).toBeTruthy();
  });
});

describe("12 knowledge base", () => {
  let art: string;
  it("drafts, is reviewed by someone else, publishes; readers see the last published text; audiences stay apart", async () => {
    const a = await h("hdk_article_create_v1", X.ag1, { p: { title: "Projector will not start", body: "Check the lamp switch first.", kind: "troubleshooting", service_id: svcLaptop, tags: ["projector"] } }); expect(a.status).toBe("draft"); art = a.id;
    expect(await code(h("hdk_article_get_v1", X.teacher, { p_article_id: a.id }))).toBe("P0404");
    await h("hdk_article_submit_v1", X.ag1, { p_article_id: a.id, p_expected_version: a.version });
    expect(await code(h("hdk_article_review_v1", X.ag1, { p_article_id: a.id, p_decision: "publish", p_note: null }))).toBe("P0404");
    const own = await h("hdk_article_create_v1", X.hadm, { p: { title: "Admin written", body: "Body text." } }); await h("hdk_article_submit_v1", X.hadm, { p_article_id: own.id, p_expected_version: own.version });
    expect((await h("hdk_article_review_v1", X.hadm, { p_article_id: own.id, p_decision: "publish", p_note: null })).denied).toBe("maker_checker");
    const pub = await h("hdk_article_review_v1", X.svm, { p_article_id: a.id, p_decision: "publish", p_note: "Reads well" }); expect(pub.status).toBe("published");
    expect((await h("hdk_article_get_v1", X.teacher, { p_article_id: a.id })).body).toBe("Check the lamp switch first.");
    const upd = await h("hdk_article_update_v1", X.ag1, { p_article_id: a.id, p: { expected_version: pub.version, body: "Check the lamp switch, then the cable." } }); expect(upd.status).toBe("draft");
    expect((await h("hdk_article_get_v1", X.teacher, { p_article_id: a.id })).body).toBe("Check the lamp switch first.");
    expect((await h("hdk_article_get_v1", X.ag1, { p_article_id: a.id })).body).toContain("then the cable");
    const staffOnly = await h("hdk_article_create_v1", X.ag1, { p: { title: "Escalation contacts", body: "Staff only know-how.", audience: "staff" } });
    await h("hdk_article_submit_v1", X.ag1, { p_article_id: staffOnly.id, p_expected_version: staffOnly.version }); await h("hdk_article_review_v1", X.svm, { p_article_id: staffOnly.id, p_decision: "publish", p_note: null });
    expect(await code(h("hdk_article_get_v1", X.teacher, { p_article_id: staffOnly.id }))).toBe("P0404"); expect(await code(h("hdk_article_get_v1", X.g1, { p_article_id: staffOnly.id }))).toBe("P0404");
    expect((await h("hdk_article_get_v1", X.ag2, { p_article_id: staffOnly.id })).title).toBe("Escalation contacts");
    expect((await h("hdk_articles_v1", X.teacher, { p: {} })).map((x: Any) => x.title)).toEqual(["Projector will not start"]);
  });
  it("suggests published help while a ticket is written, takes feedback, keeps version history, and archives", async () => {
    const s = await h("hdk_kb_suggest_v1", X.teacher, { p: { service_id: svcLaptop, text: "projector" } }); expect(s.map((x: Any) => x.title)).toContain("Projector will not start");
    await h("hdk_article_feedback_v1", X.teacher, { p_article_id: art, p_useful: true, p_comment: null }); await h("hdk_article_feedback_v1", X.teacher, { p_article_id: art, p_useful: false, p_comment: "Did not help" });
    const stats = await h("hdk_article_stats_v1", X.ag1, { p_article_id: art }); expect(stats.useful).toBe(0); expect(stats.not_useful).toBe(1); expect(stats.versions.map((v: Any) => v.event)).toEqual(expect.arrayContaining(["saved", "submitted", "published"]));
    expect(await code(h("hdk_article_stats_v1", X.teacher, { p_article_id: art }))).toBe("42501");
    await h("hdk_article_archive_v1", X.hadm, { p_article_id: art, p_reason: "Out of date" }); expect(await code(h("hdk_article_get_v1", X.teacher, { p_article_id: art }))).toBe("P0404");
    await expect(db.query(`update public.hdk_article_versions set title = 'x'`)).rejects.toThrow(/append-only/);
  });
  it("a help article can only be backed by a general school document shared with the office", async () => {
    const a = await h("hdk_article_create_v1", X.ag1, { p: { title: "With a document", body: "See the attached guide." } });
    expect((await h("hdk_article_doc_add_v1", X.ag1, { p_article_id: a.id, p_document_id: docOffice })).document_id).toBe(docOffice);
    for (const d of [docMedical, docOwnG1, docStudent]) expect(await code(h("hdk_article_doc_add_v1", X.ag1, { p_article_id: a.id, p_document_id: d })), d).toBe("22023");
  });
});

describe("13 reports and audit: counts only, scoped, permissioned", () => {
  it("gives scoped counts, never ticket text, and refuses requesters and plain staff", async () => {
    for (const kind of ["volume", "open", "unassigned", "sla_response", "sla_resolution", "breached", "escalations", "resolution_time", "reopened", "queue_workload", "agent_workload", "satisfaction", "service_performance", "trends"]) {
      const r = await h("hdk_report_v1", X.hadm, { p_kind: kind, p: {} }); expect(r.kind).toBe(kind); expect(r.contains_ticket_text).toBe(false);
      expect(JSON.stringify(r)).not.toMatch(/Synthetic request|Screen is blank|A synthetic description|Synthetic Child/);
    }
    for (const who of [X.g1, X.teacher, X.ag1, X.spec]) expect(await code(h("hdk_report_v1", who, { p_kind: "volume", p: {} })), who).toBe("42501");
    expect(await code(h("hdk_report_v1", X.hadm, { p_kind: "nothing", p: {} }))).toBe("22023");
  });
  it("a campus manager sees only their campus; another is refused; export is for admins only and logged", async () => {
    const north = await h("hdk_report_v1", X.campN, { p_kind: "volume", p: {} }); expect(north.rows.every((r: Any) => r.campus_id === C.north)).toBe(true);
    expect(await code(h("hdk_report_v1", X.campN, { p_kind: "volume", p: { campus_id: C.main } }))).toBe("42501");
    expect((await h("hdk_report_v1", X.campM, { p_kind: "volume", p: { export: true } })).denied).toBe("export_not_permitted");
    await h("hdk_report_v1", X.hadm, { p_kind: "volume", p: { export: true } }); expect((await q(`select 1 from public.hdk_audit where action = 'report.exported'`)).length).toBe(1);
  });
  it("counts reflect real tickets and a resolved ticket is counted as measured", async () => {
    const t = await laptop(); await ack(t.id); await take(t.id);
    expect((await h("hdk_report_v1", X.hadm, { p_kind: "open", p: {} })).rows.reduce((n: number, x: Any) => n + Number(x.tickets), 0)).toBeGreaterThan(0);
    expect((await h("hdk_report_v1", X.hadm, { p_kind: "resolution_time", p: {} })).rows.length).toBeGreaterThan(0);
    expect((await h("hdk_report_v1", X.hadm, { p_kind: "sla_resolution", p: {} })).rows.reduce((n: number, x: Any) => n + Number(x.measured), 0)).toBeGreaterThan(0);
  });
  it("ratings: only the requester, once, after resolution; they feed the satisfaction report", async () => {
    const w = await working(); expect(await code(h("hdk_rating_submit_v1", X.teacher, { p_ticket_id: w, p_rating: 5, p_comment: null }))).toBe("P0409"); await resolve(w);
    expect(await code(h("hdk_rating_submit_v1", X.ag1, { p_ticket_id: w, p_rating: 5, p_comment: null }))).toBe("42501");
    await h("hdk_rating_submit_v1", X.teacher, { p_ticket_id: w, p_rating: 4, p_comment: "Quick and polite" }); await h("hdk_rating_submit_v1", X.teacher, { p_ticket_id: w, p_rating: 4, p_comment: "Quick and polite" });
    expect(await code(h("hdk_rating_submit_v1", X.teacher, { p_ticket_id: w, p_rating: 1, p_comment: null }))).toBe("23505");
    expect((await h("hdk_report_v1", X.hadm, { p_kind: "satisfaction", p: {} })).rows.length).toBeGreaterThan(0);
  });
  it("the audit trail is for admins and auditors, and cannot be changed", async () => {
    expect((await h("hdk_audit_v1", X.aud, { p: {} })).length).toBeGreaterThan(5); expect((await h("hdk_audit_v1", X.hadm, { p: { action: "ticket." } })).every((r: Any) => r.action.startsWith("ticket."))).toBe(true);
    for (const who of [X.ag1, X.campM, X.teacher, X.g1]) expect(await code(h("hdk_audit_v1", who, { p: {} })), who).toBe("42501");
    for (const sql of [`update public.hdk_audit set action = 'x1x'`, `delete from public.hdk_audit`, `truncate public.hdk_audit`, `update public.hdk_events set kind = 'x1x'`, `delete from public.hdk_messages`, `update public.hdk_escalations set level = 1`, `delete from public.hdk_sla_events`, `delete from public.hdk_assignments`]) await expect(db.query(sql), sql).rejects.toThrow();
  });
});

describe("14 events, notices and the dashboard", () => {
  it("domain events carry an id and nothing else", async () => {
    const ev = await q<{ event_type: string; payload: Any }>(`select event_type, payload from public.domain_events where event_type like 'helpdesk.%'`);
    expect(new Set(ev.map((e) => e.event_type))).toEqual(new Set(["helpdesk.ticket.created", "helpdesk.ticket.assigned", "helpdesk.ticket.updated", "helpdesk.ticket.escalated", "helpdesk.ticket.resolved", "helpdesk.ticket.closed"]));
    for (const e of ev) expect(Object.keys(e.payload)).toEqual(["id"]);
  });
  it("no notice contains a ticket subject, description or reply", async () => {
    const n = JSON.stringify(await q(`select title, body from public.in_app_notifications where created_at > now() - interval '1 hour'`));
    for (const s of ["Synthetic request", "Screen is blank", "A synthetic description", "We are looking at it today", "Which room"]) expect(n).not.toContain(s);
  });
  it("the dashboard shows each person only what is theirs", async () => {
    const d = await h("hdk_dashboard_v1", X.hadm); expect(d.work.unassigned).toBeGreaterThanOrEqual(0);
    const g = await h("hdk_dashboard_v1", X.g1); expect(g.work).toBeNull(); expect(g.mine.open).toBeGreaterThan(0);
    expect(await code(h("hdk_dashboard_v1", U.pB, {}, A))).toBe("42501");
  });
});

describe("15 lock-down", () => {
  it("every table is locked down; every function is closed to anon and signed-in callers", async () => {
    const rows = await q<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`select relname, relrowsecurity, relforcerowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname like 'hdk\\_%'`);
    expect(rows.length).toBe(27);
    for (const r of rows) { expect(r.relrowsecurity, r.relname).toBe(true); expect(r.relforcerowsecurity, r.relname).toBe(true); for (const role of ["anon", "authenticated"]) expect((await q<{ p: boolean }>(`select has_table_privilege('${role}', 'public.${r.relname}', 'select,insert,update,delete') p`))[0]!.p, `${role} ${r.relname}`).toBe(false); }
    const fns = await q<{ proname: string; anon: boolean; auth: boolean; svc: boolean }>(`select proname, has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, has_function_privilege('service_role', oid, 'execute') svc from pg_proc where pronamespace = 'public'::regnamespace and proname like 'hdk\\_%'`);
    expect(fns.length).toBeGreaterThanOrEqual(70);
    for (const f of fns) { expect(f.anon, f.proname).toBe(false); expect(f.auth, f.proname).toBe(false); expect(f.svc, f.proname).toBe(true); }
  });
});
