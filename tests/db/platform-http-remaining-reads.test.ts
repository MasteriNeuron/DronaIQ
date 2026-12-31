/**
 * S13 remaining student-data reads over HTTP: Credentials (ID and admit cards), Gate student passes and the Chatbot's family context. Real route handlers, real permission gate and
 * real SQL on PGlite (multi-campus fixture); only sign-in and storage are replaced. Credentials are ID cards and QR codes: this module holds no passwords, tokens or OTPs.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T, C, U } from "./multicampus-fixture";
import { setHttpDb, httpReq, hit, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());

import { GET as credList, POST as credIssue } from "@/app/api/v1/credentials/route";
import { POST as credBulk } from "@/app/api/v1/credentials/bulk/route";
import { PATCH as credStatus } from "@/app/api/v1/credentials/[id]/route";
import { POST as credScan } from "@/app/api/v1/credentials/scan/route";
import { GET as credScans } from "@/app/api/v1/credentials/scans/route";
import { GET as feeDues } from "@/app/api/v1/payments/dues/route";
import { GET as gatePasses } from "@/app/api/v1/gate/student-passes/route";
import { createGateService } from "@/lib/modules/gate/service";
import { createChatbotService } from "@/lib/modules/chatbot/service";

let db: PGlite; let st: (n: number) => string;
const A = T.A;
const NIL = "00000000-0000-4000-8000-0000000000aa";
const ask = (h: unknown, method: string, path: string, user: string, body?: unknown, params: Record<string, string> = {}) =>
  hit(h as never, httpReq(method, path, { user, tenant: A }, body), { params: Promise.resolve(params) } as never);

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); const fx = await seedMulticampus(db); st = fx.stu; await seedEntitlements(db, [A]);
  const G = "00000000-0000-4000-8000-0000000000c1";
  await db.exec(`insert into public.guardians (id, tenant_id, full_name, phone) values ('${G}', '${A}', 'Synthetic Guardian', '+919000000000')`);
  for (const [n, campus] of [[1, C.main], [2, C.main], [14, C.north], [15, C.north]] as const) {
    await db.exec(`insert into public.student_gate_passes (tenant_id, pass_no, student_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, created_by, campus_id, guardian_id, verified_basis)
      values ('${A}', 'GP-${n}', '${st(n)}', 'Synthetic Picker ${n}', '+910000000${n}', 'uncle', 'synthetic', 'parent_phone_confirmed', '${U.pA}', '${campus}', '${G}', 'guardian_link')`);
  }
  // a pass from before campuses existed: no campus recorded
  await db.exec(`alter table public.student_gate_passes disable trigger user;
    insert into public.student_gate_passes (tenant_id, pass_no, student_id, pickup_person_name, pickup_person_phone, relationship, reason, verification_method, created_by)
    values ('${A}', 'GP-OLD', '${st(16)}', 'Synthetic Legacy Picker', '+9100000099', 'uncle', 'synthetic', 'parent_phone_confirmed', '${U.pA}');
    alter table public.student_gate_passes enable trigger user;`);
}, 300_000);

const issueAs = async (user: string, studentNo: number) => ask(credIssue, "POST", "/api/v1/credentials", user, { subject_type: "student", subject_id: st(studentNo) });

describe("Credentials (ID and admit cards): staff boundary", () => {
  it("a main-campus principal cannot issue a card for a north-campus student, and the answer is the same as for a missing student", async () => {
    const north = await issueAs(U.cpMain, 14);
    const missing = await ask(credIssue, "POST", "/api/v1/credentials", U.cpMain, { subject_type: "student", subject_id: NIL });
    expect(north.status).toBe(404); expect(missing.status).toBe(404);
    expect(north.text).toBe(missing.text);
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.campus_credentials where subject_id = '${st(14)}'`)).rows[0]!.n).toBe(0);
  });
  it("issuing for an own-campus student works; a school-wide principal may issue for any campus", async () => {
    expect((await issueAs(U.cpMain, 1)).status).toBe(201);
    expect((await issueAs(U.pA, 14)).status).toBe(201);
  });
  it("a bulk issue that includes one out-of-scope student is refused as a whole and issues nothing", async () => {
    const r = await ask(credBulk, "POST", "/api/v1/credentials/bulk", U.cpMain, { subject_type: "student", subject_ids: [st(2), st(15)] });
    expect(r.status).toBe(404);
    expect((await db.query<{ n: number }>(`select count(*)::int n from public.campus_credentials where subject_id = '${st(2)}'`)).rows[0]!.n).toBe(0);
    expect((await ask(credBulk, "POST", "/api/v1/credentials/bulk", U.cpMain, { subject_type: "student", subject_ids: [st(2), st(3)] })).status).toBe(201);
  });
  it("listing a person's cards: out of scope looks like nobody has any", async () => {
    const north = await ask(credList, "GET", `/api/v1/credentials?subject_type=student&subject_id=${st(14)}`, U.cpMain);
    const missing = await ask(credList, "GET", `/api/v1/credentials?subject_type=student&subject_id=${NIL}`, U.cpMain);
    expect(north.status).toBe(200); expect(north.json).toEqual(missing.json); expect(north.json).toEqual({ items: [] });
    const wide = await ask(credList, "GET", `/api/v1/credentials?subject_type=student&subject_id=${st(14)}`, U.pA);
    expect((wide.json as { items: unknown[] }).items.length).toBeGreaterThan(0);
  });
  it("revoking a card by guessed id is refused for another campus's card and works for an own-campus card", async () => {
    const northCard = (await db.query<{ id: string }>(`select id from public.campus_credentials where subject_id = '${st(14)}'`)).rows[0]!.id;
    const missing = await ask(credStatus, "PATCH", `/api/v1/credentials/${NIL}`, U.cpMain, { status: "revoked" }, { id: NIL });
    const north = await ask(credStatus, "PATCH", `/api/v1/credentials/${northCard}`, U.cpMain, { status: "revoked" }, { id: northCard });
    expect(north.status).toBe(missing.status); expect(north.text).toBe(missing.text);
    expect((await db.query<{ status: string }>(`select status from public.campus_credentials where id = '${northCard}'`)).rows[0]!.status).toBe("active");
  });
  it("a scan of another campus's card is an unknown card (no name, no class); the scan log leaves it out", async () => {
    const northCode = (await db.query<{ code: string }>(`select code from public.campus_credentials where subject_id = '${st(14)}'`)).rows[0]!.code;
    const ownCode = (await db.query<{ code: string }>(`select code from public.campus_credentials where subject_id = '${st(1)}'`)).rows[0]!.code;
    const body = (code: string) => ({ code, source: "gate_app" });
    const north = await ask(credScan, "POST", "/api/v1/credentials/scan", U.cpMain, body(northCode));
    const unknown = await ask(credScan, "POST", "/api/v1/credentials/scan", U.cpMain, body("ZZZZ-NOT-A-CARD"));
    expect(north.status).toBe(unknown.status);
    expect(north.text).not.toMatch(/Synthetic 14|A-14/);
    expect((north.json as { verdict?: string }).verdict).toBe((unknown.json as { verdict?: string }).verdict);
    const own = await ask(credScan, "POST", "/api/v1/credentials/scan", U.cpMain, body(ownCode));
    expect(own.text).toMatch(/Synthetic 1\b|A-1\b/);
    // a school-wide scanner sees the north student
    expect((await ask(credScan, "POST", "/api/v1/credentials/scan", U.pA, body(northCode))).text).toMatch(/Synthetic 14|A-14/);
    const log = await ask(credScans, "GET", "/api/v1/credentials/scans", U.cpMain);
    const northCardId = (await db.query<{ id: string }>(`select id from public.campus_credentials where subject_id = '${st(14)}'`)).rows[0]!.id;
    expect(JSON.stringify(log.json)).not.toContain(northCardId);
    expect(((log.json as { items: Array<{ credential_id: string | null }> }).items).some((i) => i.credential_id === northCardId)).toBe(false);
    // the school-wide scan above is logged, and the school-wide principal sees it
    const wideLog = await ask(credScans, "GET", "/api/v1/credentials/scans", U.pA);
    expect(((wideLog.json as { items: Array<{ credential_id: string | null }> }).items).some((i) => i.credential_id === northCardId)).toBe(true);
  });
  it("a staff member with no credentials permission is refused before any scope check", async () => {
    expect((await issueAs(U.parent, 1)).status).toBe(403);
    expect((await issueAs(U.outsider, 1)).status).toBeGreaterThanOrEqual(400);
  });
  it("the database helpers: batch student scope and card scope", async () => {
    const q = async (fn: string, ...a: string[]) => (await db.query<{ r: string[] }>(`select public.${fn}('${A}', '${a[0]}', ${a[1]}) r`)).rows[0]!.r;
    const ids = `array['${st(1)}','${st(14)}','${NIL}']::uuid[]`;
    expect(await q("sis_students_in_scope_v1", U.cpMain, ids)).toEqual([st(1)]);
    expect((await q("sis_students_in_scope_v1", U.pA, ids)).sort()).toEqual([st(1), st(14)].sort());
    expect(await q("sis_students_in_scope_v1", U.outsider, ids)).toEqual([]);
    expect(await q("sis_students_in_scope_v1", U.pB, ids)).toEqual([]);
    const cards = `array(select id from public.campus_credentials)`;
    const mine = await q("credentials_in_scope_v1", U.cpMain, cards);
    const all = await q("credentials_in_scope_v1", U.pA, cards);
    expect(all.length).toBeGreaterThan(mine.length);
  });
});

describe("Gate: student pass list is campus-scoped for staff", () => {
  const list = (user: string, q = "") => ask(gatePasses, "GET", `/api/v1/gate/student-passes${q}`, user);
  const nos = (r: { json: unknown }) => ((r.json as { items: Array<{ pass_no: string }> }).items).map((i) => i.pass_no).sort();
  it("a main-campus principal sees only main-campus passes", async () => {
    const r = await list(U.cpMain); expect(r.status).toBe(200);
    expect(nos(r)).toEqual(["GP-1", "GP-2"]); expect(r.text).not.toMatch(/Synthetic Picker 14|Legacy/);
  });
  it("a north-scoped admin_staff sees only north passes", async () => {
    expect(nos(await list(U.office))).toEqual(["GP-14", "GP-15"]);
  });
  it("a school-wide principal sees every pass including one recorded before campuses existed", async () => {
    expect(nos(await list(U.pA))).toEqual(["GP-1", "GP-14", "GP-15", "GP-2", "GP-OLD"]);
  });
  it("filtering by a north student id as a main-campus principal returns the same as a missing student", async () => {
    const north = await list(U.cpMain, `?student_id=${st(14)}`), missing = await list(U.cpMain, `?student_id=${NIL}`);
    expect(north.json).toEqual(missing.json); expect(north.json).toEqual({ items: [] });
  });
  it("a person with no membership of the school sees nothing", async () => {
    const r = await list(U.outsider); expect(r.status).toBeGreaterThanOrEqual(400);
  });
  it("the service fails closed for a staff actor whose scope cannot be resolved", async () => {
    const svc = createGateService((await import("@/lib/supabase/admin")).createAdminClient() as never);
    expect(await svc.listStudentPasses({ tenantId: A, userId: U.outsider, role: "admin_staff" as never })).toEqual([]);
  });
});

describe("Chatbot: a guardian's children come from the database access rule (M4), never from a bare link", () => {
  const PG = "00000000-0000-4000-8000-0000000000c2";
  const wards = async (user: string) => (await db.query<{ r: Array<{ id: string }> }>(`select public.chatbot_family_wards_v1('${A}', '${user}') r`)).rows[0]!.r.map((w) => w.id);
  const actor = { tenantId: A, userId: U.parent, role: "parent" as never };
  const scope = async (requested?: string) => (await createChatbotService((await import("@/lib/supabase/admin")).createAdminClient() as never).resolveStudentScope(actor, requested)).studentContext;
  const setLink = (set: string) => db.exec(`update public.student_guardians set ${set} where tenant_id = '${A}' and guardian_id = '${PG}' and student_id = '${st(1)}'`);

  beforeAll(async () => {
    await db.exec(`insert into public.guardians (id, tenant_id, full_name, phone, user_id) values ('${PG}', '${A}', 'Synthetic Parent', '+919000000001', '${U.parent}')`);
    await db.exec(`insert into public.student_guardians (tenant_id, student_id, guardian_id, relationship, is_primary, verification_status) values ('${A}', '${st(1)}', '${PG}', 'mother', true, 'verified')`);
  });
  it("returns nothing for a non-guardian and for another school", async () => {
    expect(await wards(U.pA)).toEqual([]);
    expect(await wards(U.pB)).toEqual([]);
  });
  it("a verified, active link gives the assistant the child; a child that is not linked is refused with the same wording as any non-ward", async () => {
    expect(await wards(U.parent)).toEqual([st(1)]);
    expect(await scope()).not.toBeNull();
    await expect(scope(st(14))).rejects.toMatchObject({ status: 403 });
    await expect(scope(NIL)).rejects.toMatchObject({ status: 403 });
  });
  it.each([
    ["suspended access", "access_state = 'suspended'", "access_state = 'active'"],
    ["revoked link", "verification_status = 'revoked'", "verification_status = 'verified'"],
    ["pending link", "verification_status = 'pending'", "verification_status = 'verified'"],
    ["disputed link", "verification_status = 'disputed'", "verification_status = 'verified'"],
  ])("a %s gives the assistant no student context at all", async (_n, bad, good) => {
    await setLink(bad);
    expect(await wards(U.parent)).toEqual([]);
    expect(await scope()).toBeNull();
    expect(await scope(st(1))).toBeNull(); // no student data, and no hint that the child exists
    await setLink(good);
    expect(await wards(U.parent)).toEqual([st(1)]);
  });
  it("an inactive guardian record gives no context", async () => {
    await db.exec(`update public.guardians set status = 'inactive' where id = '${PG}'`);
    expect(await scope()).toBeNull();
    await db.exec(`update public.guardians set status = 'active' where id = '${PG}'`);
    expect(await scope()).not.toBeNull();
  });
});

describe("Printable documents (fee receipts): staff print only students of their own campuses", () => {
  it("a main-campus principal gets the receipt of a main-campus student and nothing for a north-campus one", async () => {
    const { loadPrintDocument } = await import("@/lib/print/load");
    const ids: Record<number, string> = {};
    for (const n of [1, 14]) {
      ids[n] = (await db.query<{ id: string }>(`insert into public.fee_payments (tenant_id, student_id, amount_paise, unallocated_paise, method, idempotency_key) values ('${A}', '${st(n)}', 100000, 100000, 'cash', 'synthetic-${n}') returning id`)).rows[0]!.id;
    }
    const sess = (userId: string) => ({ userId, email: null, tenantId: A, tenantSlug: "a", schoolName: "A", role: "principal", designation: null }) as never;
    expect(await loadPrintDocument("fee-receipt", ids[1]!, sess(U.cpMain))).not.toBeNull();
    expect(await loadPrintDocument("fee-receipt", ids[14]!, sess(U.cpMain))).toBeNull();
    expect(await loadPrintDocument("fee-receipt", ids[14]!, sess(U.pA))).not.toBeNull();
  });
});

describe("Fee dues (M12/M13 payments): office roles are limited to their campuses", () => {
  const dues = (user: string, id: string) => ask(feeDues, "GET", `/api/v1/payments/dues?student_id=${id}`, user);
  it("a main-campus principal gets a north-campus student's dues exactly as for a missing student", async () => {
    const north = await dues(U.cpMain, st(14)), missing = await dues(U.cpMain, NIL);
    expect(north.status).toBe(404); expect(north.text).toBe(missing.text);
    expect(north.text).not.toMatch(/Synthetic 14|A-14/);
  });
  it("the same principal gets their own campus's student, and a school-wide principal gets any campus", async () => {
    expect((await dues(U.cpMain, st(1))).status).toBe(200);
    const wide = await dues(U.pA, st(14)); expect(wide.status).toBe(200); expect(wide.text).toMatch(/Synthetic 14|A-14/);
  });
});
