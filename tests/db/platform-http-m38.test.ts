/**
 * Second-pass HTTP verification, M38 helpdesk confidentiality, through the real routes under /api/v1/helpdesk. The database fixture is the full M38 one (duties, queues, services,
 * guardians of one child, a student, staff of two campuses, a second school, documents of every sensitivity). Seeding uses the SQL functions; every assertion is made over HTTP.
 * Request bodies and denied responses are searched for words that must never appear.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { call, type Rpc } from "@/lib/db/rpc";
import { setHttpDb, httpReq, hit, ctxId, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as ticketList, POST as ticketCreate } from "@/app/api/v1/helpdesk/tickets/route";
import { GET as ticketGet } from "@/app/api/v1/helpdesk/tickets/[id]/route";
import { GET as msgGet, POST as msgPost } from "@/app/api/v1/helpdesk/tickets/[id]/messages/route";
import { GET as attList, POST as attPost } from "@/app/api/v1/helpdesk/tickets/[id]/attachments/route";
import { GET as attDoc } from "@/app/api/v1/helpdesk/tickets/[id]/attachments/[aid]/document/route";
import { POST as assignPost } from "@/app/api/v1/helpdesk/tickets/[id]/assign/route";
import { POST as statusPost } from "@/app/api/v1/helpdesk/tickets/[id]/status/route";
import { POST as refPost } from "@/app/api/v1/helpdesk/tickets/[id]/refs/route";
import { GET as reportGet } from "@/app/api/v1/helpdesk/reports/route";
import { GET as auditGet } from "@/app/api/v1/helpdesk/audit-trail/route";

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

const NIL = "00000000-0000-4000-8000-0000000000aa";
const at = (user: string, tenant = A) => ({ user, tenant });
const T_ = (t: string) => ({ id: ctxId(t) });
const noneOf = (text: string, ...words: string[]) => { for (const w of words) expect(text, `leaked "${w}"`).not.toContain(w); };
let feeTicket = "", devTicket = "", northTicket = "", feeText = "Synthetic SECRETFEE question from guardian one";

describe("M38 over HTTP: ownership and isolation", () => {
  beforeAll(async () => {
    await seedEntitlements(db, [A, B]); setHttpDb(db);
    feeTicket = (await mk(svcFee, X.g1, { affected_student_id: S.s1, subject: "Synthetic SECRETFEE ticket", description: feeText })).id;
    devTicket = (await laptop(X.teacher, { subject: "Synthetic DEVTICKET laptop fault" })).id; await ack(devTicket); await take(devTicket);
    northTicket = (await mk(svcFee, X.g2, { affected_student_id: S.s1, subject: "Synthetic NORTHTICKET fee note" }, C.north)).id;
  }, 120_000);

  it("no session is 401; a person with no membership in the school is refused", async () => {
    expect((await hit(ticketList, httpReq("GET", "/api/v1/helpdesk/tickets", { user: null }))).status).toBe(401);
    const r = await hit(ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${feeTicket}`, at(U.outsider)), ctxId(feeTicket));
    expect([400, 403]).toContain(r.status); noneOf(r.text, "SECRETFEE");
  });

  it("the requester reads their ticket; another guardian of the same child, another family, the student and staff get exactly the answer a guessed id gets, with nothing of the ticket", async () => {
    const own = await hit(ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${feeTicket}`, at(X.g1)), ctxId(feeTicket)); expect(own.status, own.text).toBe(200); expect(own.text).toContain("SECRETFEE");
    const miss = await hit(ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${NIL}`, at(X.g2)), ctxId(NIL));
    for (const who of [X.g2, X.g3, X.stu, X.teacher, X.t2]) {
      for (const [h, p] of [[ticketGet, ""], [msgGet, "/messages"], [attList, "/attachments"]] as const) {
        const r = await hit(h, httpReq("GET", `/api/v1/helpdesk/tickets/${feeTicket}${p}`, at(who)), ctxId(feeTicket));
        expect(r.status, `${who} ${p}`).toBe(miss.status); noneOf(r.text, "SECRETFEE", feeText, "Synthetic Child");
      }
      const post = await hit(msgPost, httpReq("POST", `/api/v1/helpdesk/tickets/${feeTicket}/messages`, at(who), { kind: "requester_reply", body: "I am not the requester" }), ctxId(feeTicket));
      expect(post.status).toBe(miss.status);
    }
    expect(Number((await q<{ n: string }>(`select count(*) n from public.hdk_messages where body = 'I am not the requester'`))[0]!.n)).toBe(0);
  });

  it("search and lists: a requester's list holds only their tickets; search by subject word finds it for them and never for another family; no description or student is in any list", async () => {
    const mineR = await hit(ticketList, httpReq("GET", "/api/v1/helpdesk/tickets?mine=true&limit=100", at(X.g1))); expect(mineR.status, mineR.text).toBe(200);
    noneOf(mineR.text, "NORTHTICKET", "DEVTICKET", feeText, "Synthetic Child");
    for (const who of [X.g2, X.g3, X.stu, X.t2]) {
      const r = await hit(ticketList, httpReq("GET", "/api/v1/helpdesk/tickets?q=SECRETFEE&limit=100", at(who))); expect([200, 403, 404]).toContain(r.status); noneOf(r.text, "SECRETFEE", feeTicket);
    }
    const staff = await hit(ticketList, httpReq("GET", "/api/v1/helpdesk/tickets?limit=100", at(X.hadm))); expect(staff.status, staff.text).toBe(200);
    noneOf(staff.text, feeText, "Synthetic Child", "affected_student");
  });

  it("cross-campus: a north manager cannot see or touch a main-campus ticket, and a main manager cannot see the north one; lists are bounded", async () => {
    const miss = await hit(ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${NIL}`, at(X.campN)), ctxId(NIL));
    const cross = await hit(ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}`, at(X.campN)), ctxId(devTicket));
    expect(cross.status).toBe(miss.status); noneOf(cross.text, "DEVTICKET");
    const cross2 = await hit(ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${northTicket}`, at(X.campM)), ctxId(northTicket));
    expect(cross2.status).toBe(miss.status); noneOf(cross2.text, "NORTHTICKET");
    const l = await hit(ticketList, httpReq("GET", "/api/v1/helpdesk/tickets?limit=100", at(X.campN))); expect(l.status, l.text).toBe(200); noneOf(l.text, "DEVTICKET", "SECRETFEE"); expect(l.text).toContain("NORTHTICKET");
    const rep = await hit(reportGet, httpReq("GET", `/api/v1/helpdesk/reports?kind=volume&campus_id=${C.main}`, at(X.campN))); expect([403, 404]).toContain(rep.status);
  });

  it("cross-school: school B's administrator gets nothing of school A with either school header, and a school A id read in school B is not found", async () => {
    for (const tenant of [B, A]) {
      const r = await hit(ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}`, { user: X.bAdmin, tenant }), ctxId(devTicket));
      expect([400, 403, 404]).toContain(r.status); noneOf(r.text, "DEVTICKET");
    }
    const l = await hit(ticketList, httpReq("GET", "/api/v1/helpdesk/tickets?limit=100", at(X.bAdmin, B))); noneOf(l.text, "DEVTICKET", "SECRETFEE", "NORTHTICKET");
  });
});

describe("M38 over HTTP: conversation and attachments", () => {
  it("internal notes and handovers never reach the requester, in the ticket, in the message list or in any refusal", async () => {
    const note = await hit(msgPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/messages`, at(X.ag1), { kind: "internal_note", body: "Suspect the dock INTERNALNOTE not the cable" }), ctxId(devTicket)); expect(note.status, note.text).toBeLessThan(300);
    const rep = await hit(msgPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/messages`, at(X.ag1), { kind: "reply", body: "We are looking at it today VISIBLEREPLY" }), ctxId(devTicket)); expect(rep.status, rep.text).toBeLessThan(300);
    for (const p of ["", "/messages"]) {
      const req = await hit(p ? msgGet : ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}${p}`, at(X.teacher)), ctxId(devTicket));
      expect(req.status).toBe(200); noneOf(req.text, "INTERNALNOTE"); expect(req.text).toContain("VISIBLEREPLY");
      const agent = await hit(p ? msgGet : ticketGet, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}${p}`, at(X.ag1)), ctxId(devTicket)); expect(agent.text).toContain("INTERNALNOTE");
    }
    const forged = await hit(msgPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/messages`, at(X.teacher), { kind: "internal_note", body: "Requester pretending to be staff" }), ctxId(devTicket));
    expect([403, 404, 422]).toContain(forged.status); noneOf(forged.text, "INTERNALNOTE");
  });

  it("restricted and internal attachments: hidden from the requester, refused to open for everyone, and the refusal says nothing about the document", async () => {
    const open = await hit(attPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/attachments`, at(X.ag1), { document_id: docOffice, visibility: "internal", classification: "evidence" }), ctxId(devTicket)); expect(open.status, open.text).toBeLessThan(300);
    const rest = await hit(attPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/attachments`, at(X.ag1), { document_id: docOwnAg, classification: "restricted" }), ctxId(devTicket)); expect(rest.status, rest.text).toBeLessThan(300);
    const reqList = await hit(attList, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}/attachments`, at(X.teacher)), ctxId(devTicket)); expect(reqList.status).toBe(200); noneOf(reqList.text, "Synthetic office note", "Synthetic agent note", docOffice, docOwnAg);
    const agList = await hit(attList, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}/attachments`, at(X.ag1)), ctxId(devTicket)); noneOf(agList.text, docOwnAg, "Synthetic agent note");
    const attId = rest.json!.id as string;
    const openRest = await hit(attDoc, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}/attachments/${attId}/document`, at(X.ag1)), { params: Promise.resolve({ id: devTicket, aid: attId }) });
    expect(openRest.status).toBe(403); noneOf(openRest.text, docOwnAg, "Synthetic agent note");
    const wrongPerson = await hit(attDoc, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}/attachments/${open.json!.id}/document`, at(X.t2)), { params: Promise.resolve({ id: devTicket, aid: open.json!.id }) });
    expect(wrongPerson.status).toBe(404); noneOf(wrongPerson.text, docOffice);
    const ok = await hit(attDoc, httpReq("GET", `/api/v1/helpdesk/tickets/${devTicket}/attachments/${open.json!.id}/document`, at(X.teacher)), { params: Promise.resolve({ id: devTicket, aid: open.json!.id }) });
    expect([200, 404]).toContain(ok.status);   // an internal one is the agent's, not the requester's
  });

  it("M22 medical and M34 safeguarding records cannot be attached or referenced, and their text cannot be typed into a ticket", async () => {
    const med = await hit(attPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/attachments`, at(X.ag1), { document_id: docMedical, visibility: "internal" }), ctxId(devTicket)); expect([403, 404, 409, 422]).toContain(med.status); noneOf(med.text, "Synthetic medical file");
    for (const module of ["M22", "M34", "M35"]) {
      const r = await hit(refPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/refs`, at(X.ag1), { module, ref_type: "fac_request", ref_id: NIL }), ctxId(devTicket)); expect([400, 422], module).toContain(r.status);
    }
    const bad = await hit(ticketCreate, httpReq("POST", "/api/v1/helpdesk/tickets", at(X.g1), { idempotency_key: key(), campus_id: C.main, service_id: svcFee, subject: "Synthetic urgent note", description: "My child told me someone is hurting them and the doctor diagnosed an illness" }));
    expect([400, 422]).toContain(bad.status);
    expect(Number((await q<{ n: string }>(`select count(*) n from public.hdk_tickets where subject = 'Synthetic urgent note'`))[0]!.n)).toBe(0);
  });

  it("create over HTTP: a requester cannot choose queue, priority or channel, and replay with the same key is the same ticket", async () => {
    const k1 = key(); const body = { idempotency_key: k1, campus_id: C.main, service_id: svcFee, subject: "Synthetic HTTPCREATE fee question", description: "Please check the fee.", affected_student_id: S.s1 };
    const a = await hit(ticketCreate, httpReq("POST", "/api/v1/helpdesk/tickets", at(X.g1), body)); expect(a.status, a.text).toBeLessThan(300);
    const b = await hit(ticketCreate, httpReq("POST", "/api/v1/helpdesk/tickets", at(X.g1), body)); expect(b.json?.id).toBe(a.json?.id);
    // priority and queue chosen by a requester are ignored (the service decides them); an intake channel they may not use is refused
    const forced = await hit(ticketCreate, httpReq("POST", "/api/v1/helpdesk/tickets", at(X.g1), { ...body, idempotency_key: key(), subject: "Synthetic FORCEDFIELDS question", priority: "urgent", queue_id: qIT }));
    expect(forced.status, forced.text).toBeLessThan(300);
    const row_ = (await q<{ priority: string; queue_id: string }>(`select priority, queue_id from public.hdk_tickets where id = '${forced.json!.id}'`))[0]!;
    expect(row_.priority).toBe("normal"); expect(row_.queue_id).toBe(qFront);
    const src = await hit(ticketCreate, httpReq("POST", "/api/v1/helpdesk/tickets", at(X.g1), { ...body, idempotency_key: key(), source: "walk_in" })); expect([400, 403, 422]).toContain(src.status);
  });
});

describe("M38 over HTTP: who may reassign or move a ticket", () => {
  it("a requester, an unrelated agent and a plain agent cannot reassign; a scoped manager of another campus cannot; the refusals change nothing", async () => {
    const before = (await q<{ assigned_to: string | null; version: number }>(`select assigned_to, version from public.hdk_tickets where id = '${devTicket}'`))[0]!;
    for (const who of [X.teacher, X.t2, X.ag2, X.campN]) {
      const r = await hit(assignPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/assign`, at(who), { expected_version: before.version, user_id: X.ag2, reason: "Synthetic reassignment attempt" }), ctxId(devTicket));
      expect([403, 404, 409], `${who}`).toContain(r.status); noneOf(r.text, "DEVTICKET");
    }
    expect((await q<{ assigned_to: string | null; version: number }>(`select assigned_to, version from public.hdk_tickets where id = '${devTicket}'`))[0]).toEqual(before);
  });
  it("the right manager can, so the refusals above were about who asked", async () => {
    const v = (await q<{ version: number }>(`select version from public.hdk_tickets where id = '${devTicket}'`))[0]!.version;
    const r = await hit(assignPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/assign`, at(X.hadm), { expected_version: v, user_id: X.ag2, reason: "Synthetic legitimate reassignment" }), ctxId(devTicket));
    expect(r.status, r.text).toBeLessThan(300);
  });
  it("lifecycle: a requester cannot move a ticket into work or resolve it; a stale version is a conflict, not an overwrite", async () => {
    const v = (await q<{ version: number }>(`select version from public.hdk_tickets where id = '${devTicket}'`))[0]!.version;
    const r = await hit(statusPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/status`, at(X.teacher), { expected_version: v, to: "in_progress" }), ctxId(devTicket)); expect([403, 404]).toContain(r.status);
    const stale = await hit(statusPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/status`, at(X.ag2), { expected_version: 1, to: "in_progress" }), ctxId(devTicket)); expect([409, 422]).toContain(stale.status);
    const bogus = await hit(statusPost, httpReq("POST", `/api/v1/helpdesk/tickets/${devTicket}/status`, at(X.ag2), { expected_version: v, to: "closed" }), ctxId(devTicket)); expect([400, 422]).toContain(bogus.status);
  });
});

describe("M38 over HTTP: reports, exports and audit", () => {
  it("export is for administrators only: a campus manager is refused with no data, an administrator succeeds and the export is audited", async () => {
    const no = await hit(reportGet, httpReq("GET", "/api/v1/helpdesk/reports?kind=volume&export=true", at(X.campM))); expect(no.status).toBe(403); noneOf(no.text, "SECRETFEE", "DEVTICKET");
    const req = await hit(reportGet, httpReq("GET", "/api/v1/helpdesk/reports?kind=volume", at(X.teacher))); expect([403, 404]).toContain(req.status);
    const yes = await hit(reportGet, httpReq("GET", "/api/v1/helpdesk/reports?kind=volume&export=true", at(X.hadm))); expect(yes.status, yes.text).toBe(200);
    noneOf(yes.text, "SECRETFEE", "DEVTICKET", feeText, "INTERNALNOTE", "Synthetic Child");   // counts only
    expect(Number((await q<{ n: string }>(`select count(*) n from public.hdk_audit where action = 'report.exported'`))[0]!.n)).toBeGreaterThan(0);
  });
  it("the audit trail is for administrators and auditors only, and carries no ticket text", async () => {
    for (const who of [X.teacher, X.g1, X.ag1]) { const r = await hit(auditGet, httpReq("GET", "/api/v1/helpdesk/audit-trail", at(who))); expect([403, 404], who).toContain(r.status); noneOf(r.text, "SECRETFEE"); }
    const ok = await hit(auditGet, httpReq("GET", "/api/v1/helpdesk/audit-trail", at(X.aud))); expect(ok.status, ok.text).toBe(200); noneOf(ok.text, "SECRETFEE", feeText, "INTERNALNOTE");
  });
});
