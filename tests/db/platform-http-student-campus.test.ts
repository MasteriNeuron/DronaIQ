/**
 * S13 fix verification: the student list and the student CSV export respect the caller's campus scope.
 * Real route handlers (/api/v1/students, /api/v1/exports/students) behind the real permission gate, and direct calls of the database function, on a populated
 * two-school, multi-campus fixture. School A: 12 students at the main campus, 4 at the north campus, 1 unplaced (A-1..A-12 main, A-13..A-16 north, A-17 unplaced).
 * School B has one campus and 3 students; school C has 11. Users: school-wide principal, main-campus principal, north-campus principal, teacher, parent.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, type Rpc } from "@/lib/db/rpc";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as exportEntity } from "@/app/api/v1/exports/[entity]/route";
import { GET as studentList } from "@/app/api/v1/students/route";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A, B = T.B;
const NP = "10000000-0000-4000-8000-0000000000e1";          // principal of A limited to the north campus
const NPM = "20000000-0000-4000-8000-0000000000e1";
const E = (entity: string) => ({ params: Promise.resolve({ entity }) });
const at = (user: string | null, tenant = A) => ({ user, tenant });
const lines = (csv: string) => csv.split("\r\n").filter(Boolean).slice(1);
const nums = (csv: string) => lines(csv).map((l) => l.split(",")[0]!).sort();
const MAIN = Array.from({ length: 12 }, (_, i) => `A-${i + 1}`), NORTH = ["A-13", "A-14", "A-15", "A-16"];
const exp = (user: string | null, query = "", tenant = A) => hit(exportEntity, httpReq("GET", `/api/v1/exports/students${query}`, at(user, tenant)), E("students"));
const rpcList = (tenant: string, actor: string | null, filters: Record<string, unknown> = {}, limit = 200, offset = 0) =>
  call<Any>(rpc, "sis_list_students_scoped_v1", { p_tenant_id: tenant, p_actor_id: actor, p_filters: filters, p_limit: limit, p_offset: offset });

beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); setHttpDb(db); await seedMulticampus(db); await seedEntitlements(db, [A, B]);
  await db.exec(`
    insert into auth.users (id) values ('${NP}');
    insert into public.tenant_memberships (id, tenant_id, user_id, role, status) values ('${NPM}', '${A}', '${NP}', 'principal', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) values ('${A}', '${NPM}', 'campus', '${C.north}');
    -- hostile and sensitive values on one student of each campus
    update public.students set full_name = '=HYPERLINK("http://evil.example/x","click")', medical_notes = 'SECRETASTHMA', apaar_id = '123456789012', apaar_status = 'generated' where tenant_id = '${A}' and admission_no = 'A-3';
    update public.students set full_name = '@SUM(1+1) north', medical_notes = 'SECRETDIABETES', apaar_id = '210987654321', apaar_status = 'verified' where tenant_id = '${A}' and admission_no = 'A-14';`);
}, 300_000);

describe("S13: student export over HTTP is campus-scoped", () => {
  it("1. a main-campus principal exports exactly the main-campus students and no north-campus student", async () => {
    const r = await exp(U.cpMain); expect(r.status, r.text).toBe(200); expect(r.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(nums(r.text)).toEqual(MAIN.sort());
    for (const n of NORTH) expect(r.text).not.toContain(`${n},`);
  });
  it("2. a north-campus principal exports exactly the north-campus students and no main-campus student", async () => {
    const r = await exp(NP); expect(r.status, r.text).toBe(200); expect(nums(r.text)).toEqual([...NORTH].sort());
    for (const n of MAIN) expect(r.text).not.toMatch(new RegExp(`(^|\\r\\n)${n},`));
  });
  it("3. a school-wide principal still exports every student of the school, including the unplaced one", async () => {
    const r = await exp(U.pA); expect(r.status).toBe(200); expect(nums(r.text)).toEqual([...MAIN, ...NORTH, "A-17"].sort());
  });
  it("4. no other school appears for anyone; school B and C principals get only their own", async () => {
    for (const r of [await exp(U.pA), await exp(U.cpMain), await exp(NP)]) expect(r.text).not.toMatch(/(^|\r\n)[BC]-\d/);
    expect(nums((await exp(U.pB, "", B)).text)).toEqual(["B-1", "B-2", "B-3"]);
    const cross = await exp(U.pB, "", A); expect([400, 403]).toContain(cross.status); expect(cross.text).not.toMatch(/A-\d/);
  });
  it("5. guessed campus ids cannot widen access: the other campus, school B's campus, a made-up id, and the id in the query of the school-wide user only narrows", async () => {
    for (const camp of [C.north, C.bMain, C.south, "00000000-0000-4000-8000-0000000000ff"]) {
      const r = await exp(U.cpMain, `?campus_id=${camp}`); expect(r.status).toBe(200); expect(lines(r.text), camp).toHaveLength(0);
    }
    expect(nums((await exp(U.cpMain, `?campus_id=${C.main}`)).text)).toEqual(MAIN.sort());
    expect(nums((await exp(U.pA, `?campus_id=${C.north}`)).text)).toEqual([...NORTH].sort());
    expect(nums((await exp(U.pA, `?campus_id=${C.bMain}`)).text)).toEqual([]);                   // another school's campus: nothing
    const bogus = await exp(U.cpMain, "?campus_id=not-a-uuid"); expect([200, 400, 422]).toContain(bogus.status); expect(bogus.text).not.toMatch(/A-1[3-6],/);
  });
  it("6. search, filters and paging stay inside the campus (list route, pages of 5)", async () => {
    const get = (user: string, query: string) => hit(studentList, httpReq("GET", `/api/v1/students${query}`, at(user)));
    const seen: string[] = []; let total = -1;
    for (let off = 0; off < 40; off += 5) { const r = await get(U.cpMain, `?limit=5&offset=${off}`); expect(r.status, r.text).toBe(200); total = r.json!.total; for (const i of r.json!.items) seen.push(i.admission_no); if (r.json!.items.length === 0) break; }
    expect(total).toBe(12); expect(seen.sort()).toEqual(MAIN.sort()); expect(new Set(seen).size).toBe(seen.length);
    for (const q of ["A-14", "Synthetic 14", "north", "A-1"]) { const r = await get(U.cpMain, `?q=${encodeURIComponent(q)}`); for (const i of r.json!.items) expect(NORTH).not.toContain(i.admission_no); }
    const hit14 = await get(U.cpMain, "?q=A-14"); expect(hit14.json!.total).toBe(0); expect(hit14.json!.items).toEqual([]);
    const own = await get(NP, "?q=A-14"); expect(own.json!.total).toBe(1);
    const st = await get(U.cpMain, "?status=active&limit=200"); expect(st.json!.total).toBe(12);
  });
  it("7. counts and metadata do not reveal the restricted records: an unauthorised search looks exactly like a search that found nothing", async () => {
    const get = (user: string, query: string) => hit(studentList, httpReq("GET", `/api/v1/students${query}`, at(user)));
    const forbidden = await get(U.cpMain, "?q=A-14"), nothing = await get(U.cpMain, "?q=zzz-no-such-student");
    expect(forbidden.json).toEqual(nothing.json); expect(forbidden.status).toBe(nothing.status);
    const csvNorthOnMain = await exp(U.cpMain, `?campus_id=${C.north}`), csvNothing = await exp(U.cpMain, `?q=zzz-no-such-student`);
    expect(csvNorthOnMain.text).toBe(csvNothing.text);                                          // same header-only file
    const t = await get(U.cpMain, "?limit=1"); expect(t.json!.total).toBe(12);                   // not 17
  });
  it("8. teacher, parent and no session get no student; the refusal is the gate's, not a data answer", async () => {
    expect((await exp(null)).status).toBe(401);
    for (const u of [U.teacher, U.parent, U.acct]) { const r = await exp(u); expect(r.status, u).toBe(403); expect(r.text).not.toMatch(/A-\d|Synthetic/); }
  });
  it("9. formula cells stay defused and 10. medical notes and APAAR numbers stay out, for each scope", async () => {
    for (const [u, marker] of [[U.cpMain, "'=HYPERLINK"], [NP, "'@SUM"], [U.pA, "'=HYPERLINK"]] as const) {
      const r = await exp(u); expect(r.text).toContain(marker); for (const l of lines(r.text)) expect(l).not.toMatch(/^[=+@-]|,[=+@]/);
      expect(r.text).not.toMatch(/SECRETASTHMA|SECRETDIABETES|123456789012|210987654321|medical|apaar_id/i);
      expect(r.headers.get("content-disposition")).toMatch(/attachment; filename="students\.csv"/);
    }
  });
});

describe("S13: the database function enforces the same boundary on a direct call", () => {
  it("a campus-limited actor gets only their campus, whatever the filter says, and the totals agree", async () => {
    const main = await rpcList(A, U.cpMain); expect(main.total).toBe(12); expect(main.items.map((i: Any) => i.admission_no).sort()).toEqual(MAIN.sort());
    expect((await rpcList(A, NP)).total).toBe(4);
    expect((await rpcList(A, U.cpMain, { campus_id: C.north })).total).toBe(0);
    expect((await rpcList(A, U.cpMain, { q: "A-14" })).items).toEqual([]);
    expect((await rpcList(A, U.cpMain, {}, 5, 10)).items).toHaveLength(2);                       // page 3 of 12: only main rows
    expect((await rpcList(A, U.pA)).total).toBe(17);
    expect((await rpcList(A, U.pA, { campus_id: C.north })).total).toBe(4);
  });
  it("an actor with no usable scope gets the empty answer: other school, no membership, parent, null actor, unmapped legacy label", async () => {
    for (const [t, a] of [[A, U.pB], [A, U.outsider], [A, U.parent], [A, null], [B, U.pA], [A, U.legacy]] as const) {
      const r = await rpcList(t, a as string | null); expect(r, `${t} ${a}`).toEqual({ total: 0, items: [] });
    }
    expect((await rpcList(B, U.pB)).total).toBe(3);
  });
  it("a suspended membership and a removed campus scope lose access on the very next call", async () => {
    await db.exec(`update public.tenant_memberships set status = 'suspended' where id = '${NPM}'`);
    expect((await rpcList(A, NP)).total).toBe(0); expect((await exp(NP)).status).toBe(403);
    await db.exec(`update public.tenant_memberships set status = 'active' where id = '${NPM}'`);
    expect((await rpcList(A, NP)).total).toBe(4);
    await db.exec(`update public.student_campus_placements set valid_to = '2026-06-30' where tenant_id = '${A}' and student_id in (select id from public.students where admission_no = 'A-13')`);
    expect((await rpcList(A, NP)).total).toBe(3);                                                // moved away: no longer visible to the north principal
    expect((await rpcList(A, U.pA)).total).toBe(17);
  });
  it("the list returns the same columns as before and never a medical or APAAR field", async () => {
    const r = await rpcList(A, U.pA, { q: "A-3" }); const keys = Object.keys(r.items[0]);
    expect(keys).toEqual(expect.arrayContaining(["id", "admission_no", "full_name", "class_label", "dob", "pen_number", "apaar_status", "status"]));
    expect(keys).not.toContain("medical_notes"); expect(keys).not.toContain("apaar_id");
  });
});
