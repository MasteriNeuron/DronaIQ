import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { createFamilyService, type FamilyActor, type FamilyDb } from "@/lib/modules/family-guardian/service";
import { TA, TB, U, STUDENTS, api as mkApi, seedFam, type Exec } from "./fam-fixture";

/**
 * Module 4: the four contracts the guardian screens needed (guardian directory, preferences read, guardian profile update, case notes read),
 * through the service layer on PGlite. Synthetic data only.
 */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
let a: ReturnType<typeof mkApi>;
let svc: ReturnType<typeof createFamilyService>;
const who = (role: string, userId: string, tenantId = TA): FamilyActor => ({ tenantId, userId, role });
const code = async (p: () => unknown) => { try { await p(); return 200; } catch (e) { if (e instanceof ApiError) return e.status; if ((e as { name?: string }).name === "ZodError") return 422; throw e; } };
const rc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "OK"; };
const [S1, S2] = STUDENTS as [string, string];
const principal = who("principal", U.principal), admin = who("admin_staff", U.admin), teacher = who("teacher", U.teacher);
let g1: string, g2: string, g3: string, gBound: string;

beforeAll(async () => {
  db = await createDb(); await seedFam(x); a = mkApi(x);
  svc = createFamilyService({ ...pgliteRpc(db), from() { throw new Error("no direct table access in this test"); } } as unknown as FamilyDb);
  g1 = await a.guardian("Synthetic Asha Verma", { email: "asha@example.test" });
  g2 = await a.guardian("Synthetic Ravi Verma");
  g3 = await a.guardian("Synthetic Meera Iyer");
  gBound = await a.guardian("Synthetic Bound Parent", { user: U.p1 });
  await a.link(S1, g1, "mother");
}, 240_000);

describe("1. guardian directory: paginated and searchable", () => {
  it("lists with a total and pages without overlap", async () => {
    const p1 = await svc.listGuardians(principal, { limit: "2", offset: "0" }) as { items: { id: string }[]; total: number };
    const p2 = await svc.listGuardians(principal, { limit: "2", offset: "2" }) as { items: { id: string }[]; total: number };
    expect(p1.total).toBe(4); expect(p1.items).toHaveLength(2); expect(p2.items).toHaveLength(2);
    expect(new Set([...p1.items, ...p2.items].map((i) => i.id)).size).toBe(4);
    expect(await svc.listGuardians(principal, { limit: "2", offset: "4" })).toMatchObject({ items: [], total: 4 });
  });
  it("searches by name, by phone digits and by email, and treats % and _ as plain text", async () => {
    expect((await svc.listGuardians(admin, { q: "iyer" }) as { items: unknown[] }).items).toHaveLength(1);
    const phone = (await q<{ phone: string }>(`select phone from public.guardians where id = '${g2}'`))[0]!.phone;
    const byPhone = await svc.listGuardians(admin, { q: phone.slice(-6) }) as { items: { id: string }[] };
    expect(byPhone.items.map((i) => i.id)).toContain(g2);
    expect((await svc.listGuardians(admin, { q: "asha@example" }) as { items: unknown[] }).items).toHaveLength(1);
    expect((await svc.listGuardians(admin, { q: "%" }) as { items: unknown[] }).items).toHaveLength(0);
    expect((await svc.listGuardians(admin, { q: "Synthetic_" }) as { items: unknown[] }).items).toHaveLength(0);
  });
  it("shows link counts and whether a login is bound, without ever exposing the user id", async () => {
    const r = await svc.listGuardians(principal, { q: "Asha" }) as { items: Record<string, unknown>[] };
    expect(r.items[0]).toMatchObject({ verified_links: 1, pending_links: 0, login_bound: false });
    expect(JSON.stringify(r)).not.toContain(U.p1);
    expect((await svc.listGuardians(principal, { q: "Bound" }) as { items: { login_bound: boolean }[] }).items[0]!.login_bound).toBe(true);
  });
  it("is limited to the caller's school, and to the people who manage guardians", async () => {
    const other = await svc.listGuardians(who("principal", U.principalB, TB), {}) as { total: number };
    expect(other.total).toBe(0);
    expect(await code(() => svc.listGuardians(teacher, {}))).toBe(403);
    expect(await code(() => svc.listGuardians(who("parent", U.p1), {}))).toBe(403);
    expect(await rc(R("list_fam_guardians", { p_tenant_id: TA, p_actor_user_id: U.teacher, p_q: null, p_status: "active", p_limit: 10, p_offset: 0 }))).toBe("42501");
  });
  it("rejects bad paging and bad filters before the database", async () => {
    for (const bad of [{ limit: "0" }, { limit: "101" }, { offset: "-1" }, { status: "everything" }, { q: "x".repeat(81) }]) expect(await code(() => svc.listGuardians(principal, bad as unknown as Record<string, string>)), JSON.stringify(bad)).toBe(422);
  });
});

describe("2. communication preferences: read", () => {
  it("returns the defaults for a guardian with none, then what was saved", async () => {
    expect(await svc.getPrefs(admin, g1)).toMatchObject({ is_default: true, version: 0, language: "en", channels: ["sms", "email", "in_app"] });
    await svc.setPrefs(admin, g1, { channels: ["whatsapp", "in_app"], language: "hi", quiet_start: "21:00", quiet_end: "07:00", category_optouts: ["fees"] });
    expect(await svc.getPrefs(principal, g1)).toMatchObject({ is_default: false, version: 1, language: "hi", channels: ["whatsapp", "in_app"], category_optouts: ["fees"] });
  });
  it("a guardian reads only their own; another parent, a teacher and another school cannot", async () => {
    await svc.setPrefs(principal, gBound, { channels: ["sms"], language: "en", category_optouts: [] });
    expect(await svc.getPrefs(who("parent", U.p1), gBound)).toMatchObject({ channels: ["sms"] });
    expect(await code(() => svc.getPrefs(who("parent", U.p2), gBound))).toBe(403);
    expect(await code(() => svc.getPrefs(who("parent", U.p1), g1))).toBe(403);
    expect(await code(() => svc.getPrefs(teacher, g1))).toBe(403);
    expect(await code(() => svc.getPrefs(who("principal", U.principalB, TB), g1))).toBe(404);
  });
  it("an unknown or malformed guardian id is a clean error", async () => {
    expect(await code(() => svc.getPrefs(principal, "00000000-0000-4000-8000-00000000dead"))).toBe(404);
    expect(await code(() => svc.getPrefs(principal, "not-a-uuid"))).toBe(422);
  });
});

describe("3. guardian profile update", () => {
  it("changes the name and occupation, audits the field names and never the values", async () => {
    const r = await svc.updateGuardian(admin, g3, { full_name: "Synthetic Meera Iyer-Rao", occupation: "Engineer" }) as { status: string; changed: string[] };
    expect(r).toMatchObject({ status: "applied", changed: ["full_name", "occupation"] });
    const audit = await q<{ metadata: unknown }>(`select metadata from public.dpdp_audit_logs where tenant_id = '${TA}' and action = 'family.guardian.updated' and resource_id = '${g3}'`);
    expect(audit).toHaveLength(1); expect(JSON.stringify(audit[0]!.metadata)).not.toMatch(/Rao|Engineer/);
  });
  it("a repeated identical update changes nothing and writes no audit row", async () => {
    expect(await svc.updateGuardian(admin, g3, { full_name: "Synthetic Meera Iyer-Rao" })).toMatchObject({ status: "unchanged" });
    expect(await q(`select 1 from public.dpdp_audit_logs where action = 'family.guardian.updated' and resource_id = '${g3}'`)).toHaveLength(1);
  });
  it("phone and email can change directly only for a guardian with no login, but a phone already used by another guardian is a conflict", async () => {
    expect(await svc.updateGuardian(admin, g2, { email: "Ravi@Example.test" })).toMatchObject({ status: "applied" });
    expect((await q<{ email: string }>(`select email from public.guardians where id = '${g2}'`))[0]!.email).toBe("ravi@example.test");
    const taken = (await q<{ phone: string }>(`select phone from public.guardians where id = '${g1}'`))[0]!.phone;
    expect(await code(() => svc.updateGuardian(admin, g2, { phone: taken }))).toBe(409);
  });
  it("a guardian cannot be left without any way to be reached, and bad values are refused", async () => {
    expect(await code(() => svc.updateGuardian(admin, g1, { phone: null, email: null }))).toBe(422);
    for (const bad of [{ phone: "12345" }, { email: "not-an-email" }, { full_name: "x" }, {}, { user_id: U.p2 }, { status: "merged" }] as unknown[]) expect(await code(() => svc.updateGuardian(admin, g1, bad)), JSON.stringify(bad)).toBe(422);
    expect(await rc(R("update_fam_guardian", { p_tenant_id: TA, p_actor_user_id: U.admin, p_guardian_id: g1, p_patch: { user_id: U.p2 }, p_expected_updated_at: null }))).toBe("22023");
  });
  it("contact details of a guardian who has a login cannot be edited directly by anyone; the name can be changed by front office", async () => {
    expect(await code(() => svc.updateGuardian(admin, gBound, { email: "bound@example.test" }))).toBe(409);
    expect(await svc.updateGuardian(admin, gBound, { occupation: "Teacher" })).toMatchObject({ status: "applied" });
    expect(await code(() => svc.updateGuardian(principal, gBound, { email: "bound@example.test" }))).toBe(409);   // even a principal must use the maker-checker request
  });
  it("a protective hold freezes contact details, not the name", async () => {
    const link = (await q<{ id: string }>(`select id from public.student_guardians where guardian_id = '${g1}' and student_id = '${S1}'`))[0]!.id;
    await R("open_fam_case", { p_tenant_id: TA, p_actor_user_id: U.principal, p_kind: "safeguarding_concern", p_student_id: S1, p_guardian_id: g1, p_link_id: link, p_severity: "high", p_summary: "A concern recorded by the school for review", p_protective_hold: true });
    expect(await code(() => svc.updateGuardian(principal, g1, { email: "asha.new@example.test" }))).toBe(409);
    expect(await svc.updateGuardian(principal, g1, { occupation: "Doctor" })).toMatchObject({ status: "applied" });
  });
  it("only guardian managers of this school; not a teacher, a parent, themselves, or another school", async () => {
    expect(await code(() => svc.updateGuardian(teacher, g3, { occupation: "Pilot" }))).toBe(403);
    expect(await code(() => svc.updateGuardian(who("parent", U.p1), gBound, { occupation: "Pilot" }))).toBe(403);
    expect(await code(() => svc.updateGuardian(who("principal", U.principalB, TB), g3, { occupation: "Pilot" }))).toBe(404);
    expect(await rc(R("update_fam_guardian", { p_tenant_id: TA, p_actor_user_id: U.p1, p_guardian_id: gBound, p_patch: { occupation: "Pilot" }, p_expected_updated_at: null }))).toBe("42501");
  });
  it("a stale expected_updated_at is a conflict; a current one is accepted", async () => {
    const row = (await q<{ updated_at: string }>(`select updated_at from public.guardians where id = '${g3}'`))[0]!;
    expect(await code(() => svc.updateGuardian(admin, g3, { occupation: "Chef", expected_updated_at: "2020-01-01T00:00:00Z" }))).toBe(409);
    expect(await svc.updateGuardian(admin, g3, { occupation: "Chef", expected_updated_at: new Date(row.updated_at).toISOString() })).toMatchObject({ status: "applied" });
  });
  it("a merged or inactive record cannot be edited, and the link, verification and login state are untouched by every update", async () => {
    await q(`update public.guardians set status = 'inactive' where id = '${g2}'`);
    expect(await code(() => svc.updateGuardian(admin, g2, { occupation: "Clerk" }))).toBe(409);
    const before = await q(`select verification_status, access_state, can_pickup from public.student_guardians where guardian_id = '${g1}'`);
    await svc.updateGuardian(principal, g1, { full_name: "Synthetic Asha Verma-Nair" });
    expect(await q(`select verification_status, access_state, can_pickup from public.student_guardians where guardian_id = '${g1}'`)).toEqual(before);
    expect((await q<{ user_id: string | null }>(`select user_id from public.guardians where id = '${gBound}'`))[0]!.user_id).toBe(U.p1);
  });
});

describe("4. case notes: read", () => {
  let caseId: string;
  beforeAll(async () => {
    const link = (await q<{ id: string }>(`select id from public.student_guardians where guardian_id = '${g1}' and student_id = '${S1}'`))[0]!.id;
    const c = await R<{ case_id: string }>("open_fam_case", { p_tenant_id: TA, p_actor_user_id: U.principal, p_kind: "safeguarding_concern", p_student_id: S2, p_guardian_id: null, p_link_id: null, p_severity: "medium", p_summary: "Two relatives disagree about who may collect the child", p_protective_hold: false });
    void link; caseId = c.case_id;
    await svc.addCaseNote(principal, caseId, { note: "Spoke to the first relative today" });
    await svc.addCaseNote(who("principal", U.principal2), caseId, { note: "Second relative has not replied yet" });
  });
  it("returns the notes in time order with the case header, and pages", async () => {
    const r = await svc.listCaseNotes(principal, caseId, {}) as { case: { status: string; code: string }; items: { kind: string; note: string }[]; total: number };
    expect(r.case.status).toBe("under_review"); expect(r.total).toBe(r.items.length);
    expect(r.items.filter((i) => i.kind === "note").map((i) => i.note)).toEqual(["Spoke to the first relative today", "Second relative has not replied yet"]);
    const onlyNotes = await svc.listCaseNotes(principal, caseId, { kind: "note", limit: "1", offset: "1" }) as { items: { note: string }[]; total: number };
    expect(onlyNotes.total).toBe(2); expect(onlyNotes.items.map((i) => i.note)).toEqual(["Second relative has not replied yet"]);
  });
  it("every read is audited with who read it, never the note text", async () => {
    const rows = await q<{ actor_user_id: string; metadata: unknown }>(`select actor_user_id, metadata from public.dpdp_audit_logs where action = 'family.case.notes_read' and resource_id = '${caseId}'`);
    expect(rows.length).toBeGreaterThanOrEqual(2); expect(JSON.stringify(rows)).not.toMatch(/relative/);
  });
  it("principals only: not front office, teachers, parents or another school; a missing case is 404", async () => {
    expect(await code(() => svc.listCaseNotes(admin, caseId, {}))).toBe(403);
    expect(await code(() => svc.listCaseNotes(teacher, caseId, {}))).toBe(403);
    expect(await code(() => svc.listCaseNotes(who("parent", U.p1), caseId, {}))).toBe(403);
    expect(await code(() => svc.listCaseNotes(who("principal", U.principalB, TB), caseId, {}))).toBe(404);
    expect(await code(() => svc.listCaseNotes(principal, "00000000-0000-4000-8000-00000000dead", {}))).toBe(404);
    expect(await rc(R("list_fam_case_notes", { p_tenant_id: TA, p_actor_user_id: U.admin, p_case_id: caseId, p_kind: null, p_limit: 10, p_offset: 0 }))).toBe("42501");
  });
  it("bad paging, kinds and ids are refused before the database", async () => {
    for (const bad of [{ limit: "0" }, { limit: "201" }, { offset: "-1" }, { kind: "handoff_claimed" }]) expect(await code(() => svc.listCaseNotes(principal, caseId, bad as unknown as Record<string, string>)), JSON.stringify(bad)).toBe(422);
    expect(await code(() => svc.listCaseNotes(principal, "nope", {}))).toBe(422);
  });
});

describe("routes", () => {
  it("each contract has its route file and method, behind the right permission", async () => {
    const { readFileSync } = await import("node:fs");
    const read = (p: string) => readFileSync(`${process.cwd()}/app/api/v1/family/guardians/${p}/route.ts`, "utf8");
    expect(read("")).toMatch(/export const GET = tenantRoute\("fam:guardian_manage"/);
    expect(read("[id]/preferences")).toMatch(/export const GET = tenantRoute<\{ id: string \}>\("fam:comm_prefs"/);
    expect(read("[id]")).toMatch(/export const PATCH = tenantRoute<\{ id: string \}>\("fam:guardian_manage"/);
    expect(read("cases/[id]/notes")).toMatch(/export const GET = tenantRoute<\{ id: string \}>\("fam:case_manage"/);
    for (const p of ["", "[id]/preferences", "[id]", "cases/[id]/notes"]) expect(read(p)).not.toMatch(/tenant_id|x-tenant/);
  });
});
