/**
 * S13 follow-up verification: student detail, guardian reads, enrolment reads and the Module 4 listings respect the caller's campus scope.
 * Real route handlers behind the real permission gate, plus direct calls of the database functions, on a populated two-school, two-campus fixture.
 * School A: students A-1..A-12 at the main campus, A-13..A-16 at the north campus, A-17 unplaced. Guardians: GM (children A-1, A-2 at main only), GN (A-13 only at north),
 * GS (shared: A-3 at main and A-14 at north), GU (A-17, unplaced), GZ (no child yet). Users: school-wide principal, main principal, north principal, a principal of both campuses,
 * a teacher, parents (GM, GS) and a student account. School B has its own students and guardian.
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

import { GET as studentGet, PATCH as studentPatch } from "@/app/api/v1/students/[id]/route";
import { POST as studentLink } from "@/app/api/v1/students/[id]/guardians/route";
import { POST as studentEnrol } from "@/app/api/v1/students/[id]/enrollments/route";
import { GET as guardianList } from "@/app/api/v1/guardians/route";
import { GET as myChildren } from "@/app/api/v1/guardians/me/children/route";
import { GET as studentMe } from "@/app/api/v1/students/me/route";
import { GET as famGuardians } from "@/app/api/v1/family/guardians/route";
import { GET as famLists } from "@/app/api/v1/family/guardians/lists/[what]/route";
import { GET as famRelationships } from "@/app/api/v1/family/guardians/students/[id]/relationships/route";
import { PATCH as famGuardianPatch } from "@/app/api/v1/family/guardians/[id]/route";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const id = (k: string, n: number) => `${k}0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NP = id("1", 1), NPM = id("2", 1), BP = id("1", 2), BPM = id("2", 2), PS = id("1", 3), PSM = id("2", 3), PG = id("1", 4), PGM = id("2", 4), STU = id("1", 5), STUM = id("2", 5);
const G = { m: id("3", 1), n: id("3", 2), s: id("3", 3), u: id("3", 4), z: id("3", 5), b: id("3", 6) };
const S = (n: number) => `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;      // matches the fixture's student ids for school A (a-prefix)
let st: (n: number) => string;
const at = (user: string | null, tenant = A) => ({ user, tenant });
const get = (h: never, path: string, user: string | null, params?: unknown, tenant = A) => hit(h, httpReq("GET", path, at(user, tenant)), params as never);
const NIL = "00000000-0000-4000-8000-0000000000aa";
const lines = (xs: Any[]) => xs.map((x) => x.admission_no ?? x.full_name);

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A, B]);
  void S;
  await db.exec(`
    insert into auth.users (id) values ('${NP}'), ('${BP}'), ('${PS}'), ('${PG}'), ('${STU}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values
      ('${NPM}', '${A}', '${NP}', 'principal', 'active'), ('${BPM}', '${A}', '${BP}', 'principal', 'active'),
      ('${PSM}', '${A}', '${PS}', 'parent', 'active'), ('${PGM}', '${A}', '${PG}', 'parent', 'active'), ('${STUM}', '${A}', '${STU}', 'student', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${A}', '${NPM}', 'campus', '${C.north}'), ('${A}', '${BPM}', 'campus', '${C.main}'), ('${A}', '${BPM}', 'campus', '${C.north}');
    insert into public.guardians (id, tenant_id, full_name, phone, email, user_id) values
      ('${G.m}', '${A}', 'Synthetic MAINONLYGUARDIAN', '+919800000001', 'gm@example.test', '${PG}'),
      ('${G.n}', '${A}', 'Synthetic NORTHONLYGUARDIAN', '+919800000002', 'gn@example.test', null),
      ('${G.s}', '${A}', 'Synthetic SHAREDGUARDIAN', '+919800000003', 'gs@example.test', '${PS}'),
      ('${G.u}', '${A}', 'Synthetic UNPLACEDGUARDIAN', '+919800000004', null, null),
      ('${G.z}', '${A}', 'Synthetic NOCHILDGUARDIAN', '+919800000005', null, null),
      ('${G.b}', '${B}', 'Synthetic SCHOOLBGUARDIAN', '+919800000006', null, null);
    update public.students set user_id = '${STU}' where id = '${st(1)}';`);
  const link = (stu: string, g: string, t = A) => `('${t}', '${stu}', '${g}', 'mother')`;
  await db.exec(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values
    ${[link(st(1), G.m), link(st(2), G.m), link(st(3), G.s), link(st(14), G.s), link(st(13), G.n), link(st(17), G.u)].join(",")}`);
  const stuB = fx.stuB(1);
  await db.exec(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship) values ('${B}', '${stuB}', '${G.b}', 'mother')`);
}, 300_000);

describe("S13 follow-up over HTTP: student detail", () => {
  it("1+2. each campus principal reads their own student and gets exactly the answer a nonexistent id gets for the other campus's student, with nothing of that student in the body", async () => {
    const missing = await get(studentGet as never, `/api/v1/students/${NIL}`, U.cpMain, ctxId(NIL));
    expect(missing.status).toBe(404);
    const own = await get(studentGet as never, `/api/v1/students/${st(1)}`, U.cpMain, ctxId(st(1))); expect(own.status, own.text).toBe(200); expect(own.json!.admission_no).toBe("A-1");
    const cross = await get(studentGet as never, `/api/v1/students/${st(14)}`, U.cpMain, ctxId(st(14)));
    expect(cross.status).toBe(missing.status); expect(cross.json).toEqual(missing.json); expect(cross.text).not.toMatch(/A-14|SHAREDGUARDIAN|gs@example/);
    const north = await get(studentGet as never, `/api/v1/students/${st(14)}`, NP, ctxId(st(14))); expect(north.status).toBe(200);
    const cross2 = await get(studentGet as never, `/api/v1/students/${st(1)}`, NP, ctxId(st(1))); expect(cross2.status).toBe(404); expect(cross2.text).not.toMatch(/A-1\b|MAINONLYGUARDIAN/);
  });
  it("3. the school-wide principal reads both campuses and the unplaced student; a principal holding both campuses reads both", async () => {
    for (const n of [1, 14, 17]) expect((await get(studentGet as never, `/api/v1/students/${st(n)}`, U.pA, ctxId(st(n)))).status, `A-${n}`).toBe(200);
    for (const n of [1, 14]) expect((await get(studentGet as never, `/api/v1/students/${st(n)}`, BP, ctxId(st(n)))).status).toBe(200);
    expect((await get(studentGet as never, `/api/v1/students/${st(17)}`, BP, ctxId(st(17)))).status).toBe(404);   // unplaced is school-wide only
    expect((await get(studentGet as never, `/api/v1/students/${st(17)}`, U.cpMain, ctxId(st(17)))).status).toBe(404);
  });
  it("4+5. another school's student and a person with no membership: nothing", async () => {
    const stuB = (await db.query<{ id: string }>(`select id from public.students where tenant_id = '${B}' limit 1`)).rows[0]!.id;
    for (const u of [U.pA, U.cpMain]) expect((await get(studentGet as never, `/api/v1/students/${stuB}`, u, ctxId(stuB))).status).toBe(404);
    const r = await get(studentGet as never, `/api/v1/students/${st(1)}`, U.outsider, ctxId(st(1))); expect([400, 403, 404]).toContain(r.status); expect(r.text).not.toContain("A-1");
    expect((await get(studentGet as never, `/api/v1/students/${st(1)}`, U.pB, ctxId(st(1)), B)).status).toBe(404);
    expect((await get(studentGet as never, `/api/v1/students/${st(1)}`, null, ctxId(st(1)))).status).toBe(401);
  });
  it("6+7. a suspended membership and an ended campus placement lose access on the next request", async () => {
    await db.exec(`update public.tenant_memberships set status = 'suspended' where id = '${NPM}'`);
    expect([403, 404]).toContain((await get(studentGet as never, `/api/v1/students/${st(14)}`, NP, ctxId(st(14)))).status);
    await db.exec(`update public.tenant_memberships set status = 'active' where id = '${NPM}'`);
    expect((await get(studentGet as never, `/api/v1/students/${st(14)}`, NP, ctxId(st(14)))).status).toBe(200);
    await db.exec(`update public.student_campus_placements set valid_to = '2026-06-30' where student_id = '${st(16)}'`);
    expect((await get(studentGet as never, `/api/v1/students/${st(16)}`, NP, ctxId(st(16)))).status).toBe(404);
    expect((await get(studentGet as never, `/api/v1/students/${st(16)}`, U.pA, ctxId(st(16)))).status).toBe(200);
    await db.exec(`update public.student_campus_placements set valid_to = null where student_id = '${st(16)}'`);
  });
  it("12. the nested records of an in-scope student are only that student's: enrolments and the guardians' link for this student, never the shared guardian's other child", async () => {
    const r = await get(studentGet as never, `/api/v1/students/${st(3)}`, U.cpMain, ctxId(st(3))); expect(r.status).toBe(200);
    const gs = (r.json!.guardians as Any[]).find((g) => g.guardian_id === G.s)!; expect(gs).toBeTruthy();
    expect(JSON.stringify(r.json)).not.toMatch(/A-14|st14|"student_id"/); expect(Object.keys(gs)).not.toContain("student_id"); expect(Object.keys(gs)).not.toContain("children");
  });
  it("write routes that take a student id answer the same way: update, link and enrol on another campus's student change nothing", async () => {
    const before = (await db.query(`select full_name from public.students where id = '${st(14)}'`)).rows[0];
    const p = await hit(studentPatch as never, httpReq("PATCH", `/api/v1/students/${st(14)}`, at(U.cpMain), { full_name: "Synthetic Hijack" }), ctxId(st(14))); expect(p.status).toBe(404);
    const l = await hit(studentLink as never, httpReq("POST", `/api/v1/students/${st(14)}/guardians`, at(U.cpMain), { guardian_id: G.m, relationship: "father" }), ctxId(st(14))); expect(l.status).toBe(404);
    const e = await hit(studentEnrol as never, httpReq("POST", `/api/v1/students/${st(14)}/enrollments`, at(U.cpMain), { class_id: NIL, section_id: NIL, academic_session_id: NIL }), ctxId(st(14))); expect(e.status).toBe(404);
    expect((await db.query(`select full_name from public.students where id = '${st(14)}'`)).rows[0]).toEqual(before);
    const ok = await hit(studentPatch as never, httpReq("PATCH", `/api/v1/students/${st(2)}`, at(U.cpMain), { full_name: "Synthetic Renamed Two" }), ctxId(st(2))); expect(ok.status, ok.text).toBeLessThan(300);
  });
});

describe("S13 follow-up over HTTP: guardian reads", () => {
  it("9+10. the guardian directory holds only guardians linked to an in-scope student, and child counts cover only in-scope children; no out-of-scope name appears", async () => {
    const main = await get(guardianList as never, "/api/v1/guardians?limit=100", U.cpMain); expect(main.status, main.text).toBe(200);
    expect(main.json!.items.map((g: Any) => g.full_name).sort()).toEqual(["Synthetic MAINONLYGUARDIAN", "Synthetic SHAREDGUARDIAN"]); expect(main.json!.total).toBe(2);
    expect(main.json!.items.find((g: Any) => g.id === G.s).children).toBe(1);                       // not 2: A-14 is north
    expect(main.json!.items.find((g: Any) => g.id === G.m).children).toBe(2);
    expect(main.text).not.toMatch(/NORTHONLY|UNPLACED|NOCHILD|SCHOOLB|A-14|A-13/);
    const north = await get(guardianList as never, "/api/v1/guardians?limit=100", NP); expect(north.json!.items.map((g: Any) => g.full_name).sort()).toEqual(["Synthetic NORTHONLYGUARDIAN", "Synthetic SHAREDGUARDIAN"]);
    expect(north.json!.items.find((g: Any) => g.id === G.s).children).toBe(1);
    const all = await get(guardianList as never, "/api/v1/guardians?limit=100", U.pA); expect(all.json!.total).toBe(5); expect(all.json!.items.find((g: Any) => g.id === G.s).children).toBe(2);
    expect(all.text).not.toContain("SCHOOLBGUARDIAN");
  });
  it("13. search and paging stay inside the scope; an out-of-scope guardian searched by name looks like no match", async () => {
    const hitN = await get(guardianList as never, "/api/v1/guardians?q=NORTHONLY", U.cpMain); const none = await get(guardianList as never, "/api/v1/guardians?q=zzzz-nobody", U.cpMain);
    expect(hitN.json).toEqual(none.json);
    const p1 = await get(guardianList as never, "/api/v1/guardians?limit=1&offset=0", U.cpMain), p2 = await get(guardianList as never, "/api/v1/guardians?limit=1&offset=1", U.cpMain), p3 = await get(guardianList as never, "/api/v1/guardians?limit=1&offset=2", U.cpMain);
    expect(p1.json!.total).toBe(2); expect([...p1.json!.items, ...p2.json!.items].map((g: Any) => g.id).sort()).toEqual([G.m, G.s].sort()); expect(p3.json!.items).toEqual([]);
  });
  it("Module 4 guardian directory, lists and student relationships obey the same scope", async () => {
    const d = await get(famGuardians as never, "/api/v1/family/guardians?limit=100", U.cpMain); expect(d.status, d.text).toBe(200);
    expect(d.json!.items.map((g: Any) => g.full_name).sort()).toEqual(["Synthetic MAINONLYGUARDIAN", "Synthetic SHAREDGUARDIAN"]); expect(d.json!.total).toBe(2);
    const shared = d.json!.items.find((g: Any) => g.id === G.s); expect(shared.verified_links + shared.pending_links).toBe(1);
    expect(d.text).not.toMatch(/NORTHONLY|UNPLACED|NOCHILD|SCHOOLB/);
    expect((await get(famGuardians as never, "/api/v1/family/guardians?limit=100", U.pA)).json!.total).toBe(5);
    const links = await get(famLists as never, "/api/v1/family/guardians/lists/links", U.cpMain, { params: Promise.resolve({ what: "links" }) }); expect(links.status, links.text).toBe(200);
    expect((links.json!.items as Any[]).every((l) => [st(1), st(2), st(3)].includes(l.student_id))).toBe(true); expect(links.text).not.toMatch(new RegExp(`${st(13)}|${st(14)}|${st(17)}`));
    expect(((await get(famLists as never, "/api/v1/family/guardians/lists/links", U.pA, { params: Promise.resolve({ what: "links" }) })).json!.items as Any[])).toHaveLength(6);
    const rel = await get(famRelationships as never, `/api/v1/family/guardians/students/${st(14)}/relationships`, U.cpMain, ctxId(st(14))); expect(rel.status).toBe(404); expect(rel.text).not.toMatch(/SHAREDGUARDIAN|gs@example/);
    expect((await get(famRelationships as never, `/api/v1/family/guardians/students/${st(3)}/relationships`, U.cpMain, ctxId(st(3)))).status).toBe(200);
    const patch = await hit(famGuardianPatch as never, httpReq("PATCH", `/api/v1/family/guardians/${G.n}`, at(U.cpMain), { full_name: "Synthetic Hijack" }), ctxId(G.n)); expect(patch.status).toBe(404);
    expect((await db.query(`select full_name from public.guardians where id = '${G.n}'`)).rows[0]).toEqual({ full_name: "Synthetic NORTHONLYGUARDIAN" });
  });
});

describe("S13 follow-up: self-service and cross-campus duties are unchanged", () => {
  it("14. a parent still sees their own children, including a shared guardian's child at another campus; a student still sees themselves; staff scope is not applied to them", async () => {
    const kids = await get(myChildren as never, "/api/v1/guardians/me/children", PS); expect(kids.status, kids.text).toBe(200);
    expect((kids.json!.items as Any[]).map((c) => c.admission_no).sort()).toEqual(["A-14", "A-3"]);     // both campuses: it is their family, not a staff scope
    const own = await get(myChildren as never, "/api/v1/guardians/me/children", PG); expect((own.json!.items as Any[]).map((c) => c.admission_no).sort()).toEqual(["A-1", "A-2"]);
    const me = await get(studentMe as never, "/api/v1/students/me", STU); expect(me.status, me.text).toBe(200); expect(me.json!.admission_no).toBe("A-1");
    for (const u of [PS, PG, STU]) { const r = await get(guardianList as never, "/api/v1/guardians", u); expect(r.status).toBe(403); expect(r.text).not.toMatch(/Synthetic/); const d = await get(studentGet as never, `/api/v1/students/${st(14)}`, u, ctxId(st(14))); expect([403, 404]).toContain(d.status); expect(d.text).not.toContain("A-14"); }
  });
  it("15. existing cross-campus duties: a person scoped to both campuses and a school-wide person keep every record they are entitled to", async () => {
    const both = await get(guardianList as never, "/api/v1/guardians?limit=100", BP); expect(both.json!.total).toBe(3);   // GM, GN, GS: not the unplaced or childless guardian
    expect((await get(studentGet as never, `/api/v1/students/${st(13)}`, BP, ctxId(st(13)))).status).toBe(200);
    expect((await get(guardianList as never, "/api/v1/guardians?limit=100", U.pA)).json!.total).toBe(5);
  });
});

describe("S13 follow-up: the database functions enforce the same boundary directly (including enrolment nesting)", () => {
  const detail = (tenant: string, actor: string | null, student: string) => call<Any>(rpc, "sis_get_student_scoped_v1", { p_tenant_id: tenant, p_actor_id: actor, p_student_id: student, p_include_medical: false });
  it("11. detail, with its enrolments, is null for another campus, another school, no membership and a null actor; present for the right ones", async () => {
    expect(await detail(A, U.cpMain, st(14))).toBeNull(); expect(await detail(A, NP, st(1))).toBeNull(); expect(await detail(B, U.pA, st(1))).toBeNull();
    expect(await detail(A, U.outsider, st(1))).toBeNull(); expect(await detail(A, null, st(1))).toBeNull(); expect(await detail(A, PS, st(3))).toBeNull();   // a parent account is not staff
    const ok = await detail(A, U.cpMain, st(1)); expect(ok.admission_no).toBe("A-1"); expect(Array.isArray(ok.enrollments)).toBe(true); expect(ok).not.toHaveProperty("medical_notes");
  });
  it("guards: student and guardian in-scope answers for each caller, and guessed ids give false", async () => {
    const ins = (a: string | null, s: string) => call<boolean>(rpc, "sis_student_in_scope_v1", { p_tenant_id: A, p_actor_id: a, p_student_id: s });
    const ing = (a: string | null, g: string) => call<boolean>(rpc, "sis_guardian_in_scope_v1", { p_tenant_id: A, p_actor_id: a, p_guardian_id: g });
    expect(await ins(U.cpMain, st(1))).toBe(true); expect(await ins(U.cpMain, st(14))).toBe(false); expect(await ins(U.pA, st(17))).toBe(true); expect(await ins(U.cpMain, NIL)).toBe(false);
    expect(await ing(U.cpMain, G.s)).toBe(true); expect(await ing(U.cpMain, G.n)).toBe(false); expect(await ing(U.cpMain, G.u)).toBe(false); expect(await ing(U.pA, G.z)).toBe(true); expect(await ing(U.pA, G.b)).toBe(false);
  });
  it("M4 listing function: unknown list names fail, a scoped caller gets only rows of their students, other kinds of caller get nothing", async () => {
    const lst = (a: string | null, what: string, f: Record<string, unknown> = {}) => call<Any>(rpc, "fam_list_scoped_v1", { p_tenant_id: A, p_actor_id: a, p_what: what, p_filters: f, p_limit: 100 });
    await expect(lst(U.pA, "nope")).rejects.toBeTruthy();
    expect((await lst(U.cpMain, "links")).items).toHaveLength(3); expect((await lst(NP, "links")).items).toHaveLength(2); expect((await lst(U.pA, "links")).items).toHaveLength(6);
    expect((await lst(U.cpMain, "links", { student_id: st(14) })).items).toEqual([]); expect((await lst(PS, "links")).items).toEqual([]); expect((await lst(null, "links")).items).toEqual([]);
    for (const w of ["grants", "evidence", "link_events", "custody_orders", "custody_restrictions", "households", "household_members", "student_relations", "emergency_contacts", "pickup_persons", "consent_notices", "consent_requests", "consents", "consent_state", "dispatches", "duplicates", "merges", "access_log", "adapters"])
      expect(Array.isArray((await lst(U.cpMain, w)).items), w).toBe(true);
  });
  it("the leak was real: the unscoped functions that the routes used before still return the north student and the shared guardian's other child, which is why no route calls them now", async () => {
    expect((await call<Any>(rpc, "sis_get_student", { p_tenant_id: A, p_student_id: st(14), p_include_medical: false })).admission_no).toBe("A-14");
    const dir = await call<Any>(rpc, "sis_list_guardians", { p_tenant_id: A, p_q: null, p_limit: 100, p_offset: 0 });
    expect(dir.total).toBe(5); expect(dir.items.find((g: Any) => g.id === G.s).children).toBe(2);
  });
});

