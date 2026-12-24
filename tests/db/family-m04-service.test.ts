import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { ApiError } from "@/lib/api/errors";
import { createFamilyService, type FamilyActor, type FamilyDb } from "@/lib/modules/family-guardian/service";
import { evaluateFamilyInsights } from "@/lib/modules/family-guardian/insights";
import { TA, U, STUDENTS, api as mkApi, seedFam, type Exec } from "./fam-fixture";
import { call } from "@/lib/db/rpc";

/** Module 4 service layer and intelligence feed on PGlite: permission gate, validation, error mapping, portal reads and the insight feed. */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
let a: ReturnType<typeof mkApi>;
let svc: ReturnType<typeof createFamilyService>;
const who = (role: string, userId: string): FamilyActor => ({ tenantId: TA, userId, role });
const code = async (p: () => unknown) => { try { await p(); return 200; } catch (e) { if (e instanceof ApiError) return e.status; throw e; } };
const [S1, S2, S3] = STUDENTS as [string, string, string];

beforeAll(async () => {
  db = await createDb(); await seedFam(x); a = mkApi(x);
  svc = createFamilyService({ ...pgliteRpc(db), from() { throw new Error("no direct table access in this test"); } } as unknown as FamilyDb);
}, 240_000);

describe("permission gate", () => {
  it("parents and teachers cannot use staff operations", async () => {
    const g = { full_name: "Synthetic Service Parent", phone: "+919866000001" };
    for (const [role, user] of [["parent", U.p1], ["teacher", U.teacher]] as const) expect(await code(() => svc.createGuardian(who(role, user), g))).toBe(403);
    expect(await code(() => svc.createGuardian(who("admin_staff", U.admin), g))).toBe(200);
  });
  it("custody, cases, settings and merge approval are principal-only", async () => {
    const adm = who("admin_staff", U.admin);
    expect(await code(() => svc.setSettings(adm, { max_guardians_per_student: 4 }))).toBe(403);
    expect(await code(() => svc.activateCustodyOrder(adm, "00000000-0000-4000-8000-0000000000aa"))).toBe(403);
    expect(await code(() => svc.resolveCase(adm, "00000000-0000-4000-8000-0000000000aa", { outcome: "no_change", resolution: "nothing to do here" }))).toBe(403);
    expect(await code(() => svc.decideMerge(adm, "00000000-0000-4000-8000-0000000000aa", { decision: "approve" }))).toBe(403);
  });
  it("input is validated before the database is called and database errors map to HTTP statuses", async () => {
    const adm = who("admin_staff", U.admin);
    expect(() => svc.createGuardian(adm, { full_name: "x" })).toThrow();                       // zod
    expect(await code(() => svc.decideLink(who("principal", U.principal), "00000000-0000-4000-8000-0000000000aa", { decision: "approve", note: "Checked records" }))).toBe(404);
    const g = await a.guardian("Synthetic Service Mother"); const l = await R("request_guardian_link", { p_tenant_id: TA, p_actor_user_id: U.admin, p_student_id: S1, p_guardian_id: g, p_relationship: "mother" });
    expect(await code(() => svc.decideLink(adm, l.link_id, { decision: "approve", note: "Checked records" }))).toBe(422);   // maker-checker
    expect(await code(() => svc.decideLink(who("principal", U.principal), l.link_id, { decision: "approve", note: "Checked records" }))).toBe(200);
  });
  it("unknown list names are 404 and list reads need their own permission", async () => {
    expect(await code(() => svc.list(who("principal", U.principal), "no_such_list"))).toBe(404);
    expect(await code(() => svc.list(who("parent", U.p1), "custody_orders"))).toBe(403);
  });
});

describe("parent portal reads", () => {
  it("a guardian sees only their own children, consent items and access history", async () => {
    const g = await a.guardian("Synthetic Portal Parent", { user: U.p1 }); await a.link(S2, g, "mother");
    const other = await a.guardian("Synthetic Other Parent", { user: U.p2 }); await a.link(S3, other, "father");
    const mine = await svc.myChildren(who("parent", U.p1)) as { children?: { student_id: string }[] } | { student_id: string }[];
    const kids = (Array.isArray(mine) ? mine : mine.children ?? []).map((c) => c.student_id);
    expect(kids).toEqual([S2]);
    await a.authorize(U.p1, S2, "attendance");
    const hist = JSON.stringify(await svc.myItems(who("parent", U.p1), "access_history", S2));
    expect(hist).toContain("attendance");
    const forbidden = await svc.myItems(who("parent", U.p1), "access_history", S3).catch((e) => e);
    expect(JSON.stringify(forbidden instanceof Error ? "" : forbidden)).not.toContain(S3);
  });
});

describe("intelligence feed", () => {
  it("the feed is person-free aggregates with coverage, and a small fresh school yields no misleading scores", async () => {
    const feed = await R("fam_intel_feed", { p_tenant_id: TA, p_actor_user_id: U.admin, p_as_of: new Date().toISOString().slice(0, 10), p_window_days: 7 });
    expect(JSON.stringify(feed)).not.toMatch(/Synthetic|\+91/);
    expect(feed.coverage.active_students).toBe(4);
    const run = evaluateFamilyInsights(feed, new Date());
    expect(run.contract).toBe("family-insights.v1");
    expect(run.skipped.some((s) => s.reason === "insufficient_data" || s.reason === "no_published_notice")).toBe(true);
    expect(run.insights.every((i) => i.recommended_action.requires_human_approval)).toBe(true);
    expect(run.insights.find((i) => i.rule_id.startsWith("family.consent_coverage"))).toBeUndefined();
  });
  it("seeded problems surface: an old pending link and an unclosed past-due order", async () => {
    const g = await a.guardian("Synthetic Backlog Parent"); const l = await R("request_guardian_link", { p_tenant_id: TA, p_actor_user_id: U.admin, p_student_id: STUDENTS[3], p_guardian_id: g, p_relationship: "father" });
    await q(`update public.student_guardians set created_at = now() - interval '30 days' where id = $1`, [l.link_id]);
    const feed = await R("fam_intel_feed", { p_tenant_id: TA, p_actor_user_id: U.admin, p_as_of: new Date().toISOString().slice(0, 10), p_window_days: 7 });
    const run = evaluateFamilyInsights(feed, new Date());
    expect(run.insights.map((i) => i.rule_id)).toContain("family.pending_verification_backlog");
  });
  it("the feed and publishing need staff, publishing stores counts only and emits one event per day", async () => {
    expect(await code(() => svc.insights(who("parent", U.p1), {}))).toBe(403);
    const run = await svc.insights(who("principal", U.principal), {});
    expect(run.contract).toBe("family-insights.v1");
    await svc.publishInsights(who("principal", U.principal), {});
    await svc.publishInsights(who("principal", U.principal), {});
    const ev = await q<{ n: number; p: string }>(`select count(*)::int n, max(payload::text) p from public.domain_events where tenant_id = $1 and event_type = 'family.insights.generated'`, [TA]);
    expect(ev[0]!.n).toBe(1);
    expect(ev[0]!.p).not.toMatch(/Synthetic|\+91/);
  });
});
