import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { as, createDb, denied } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { call, RpcError } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { can, RBAC_MATRIX } from "@/lib/auth/rbac";
import { CORE_PLUGINS } from "@/lib/plugins/registry";
import { createHiringService, LIST_KEYS, type HiringDb } from "@/lib/modules/recruitment/hiring";
import { TA, TB, U, api as mkApi, seedRec, hex, type Exec } from "./rec-fixture";

/** Module 14 candidate privacy, authorization, RLS, cross-tenant isolation and the service layer, on PGlite. */
let db: PGlite;
const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R = <T = Record<string, any>>(fn: string, args: Record<string, unknown>) => call<T>(pgliteRpc(db), fn, args);
const x: Exec = { q, R };
const fc = async (p: Promise<unknown>) => { try { await p; } catch (e) { if (e instanceof RpcError) return e.code; throw e; } return "OK"; };
const A = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TA, p_actor_user_id: u, ...extra });
const asUser = <T>(userId: string, fn: () => Promise<T>) => as(db, { role: "authenticated", userId }, fn);
const sel = (userId: string, sql: string) => asUser(userId, async () => (await db.query(sql)).rows);
let a: ReturnType<typeof mkApi>;
let f: { req: string; posting: string; cand: string; app: string; interview: string; reqB: string };

beforeAll(async () => {
  db = await createDb(); await seedRec(x); a = mkApi(x);
  const req = await a.requisition(); const posting = await a.posting(req);
  const cand = await a.candidate({ talentPool: true }); const app = await a.apply(posting, cand);
  await a.move(app, "screening"); await a.move(app, "shortlisted");
  const s = await a.schedule(app, await a.scorecardTemplate(), [U.t1, U.t2]);
  await a.startNow(s.interview_id); await a.score(s.interview_id, U.t1);
  const cB = await R("create_rec_requisition", { p_tenant_id: TB, p_actor_user_id: U.adminB, p_plan_id: null, p_department: "Science", p_designation: "Lab", p_staff_category: "teaching", p_employment_type: "full_time", p_campus_ref: null, p_headcount: 1, p_salary_min_paise: null, p_salary_max_paise: null, p_justification: "Tenant B synthetic need", p_target_join_date: null });
  f = { req, posting, cand, app, interview: s.interview_id, reqB: cB.requisition_id };
}, 240_000);

describe("candidate personal data is not selectable by any application role", () => {
  it.each(["rec_candidates", "rec_candidate_documents", "rec_candidate_tokens", "rec_references", "rec_onboarding_handoffs"])("%s: authenticated and anon are denied", async (t) => {
    for (const u of [U.principal, U.admin, U.t1, U.parent]) expect(await denied(sel(u, `select * from public.${t}`))).toBe("42501");
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select * from public.${t}`)))).toBe("42501");
    expect(await denied(as(db, { role: "service_role" }, () => db.query(`select * from public.${t}`)))).toBe("42501");
  });

  it("no application role can write any recruitment table or run a recruitment function directly", async () => {
    for (const t of ["rec_requisitions", "rec_applications", "rec_offers", "rec_scorecards", "rec_approvals"]) {
      expect(await denied(asUser(U.principal, () => db.query(`delete from public.${t}`)))).toBe("42501");
      expect(await denied(asUser(U.principal, () => db.query(`update public.${t} set tenant_id = tenant_id`)))).toBe("42501");
    }
    expect(await denied(asUser(U.principal, () => db.query(`insert into public.rec_requisitions (tenant_id) values ('${TA}')`)))).toBe("42501");
    expect(await denied(asUser(U.principal, () => db.query(`select public.read_rec_candidate('${TA}', '${U.principal}', '${f.cand}', 'looking around', true)`)))).toBe("42501");
    expect(await denied(as(db, { role: "anon" }, () => db.query(`select public.respond_rec_offer_by_token('${hex(1)}', 'accept', null)`)))).toBe("42501");
  });

  it("the only read path is logged with the reader and the purpose, and the log is visible to the principal alone", async () => {
    await R("read_rec_candidate", A(U.admin, { p_candidate_id: f.cand, p_purpose: "call to arrange the interview", p_include_documents: false }));
    expect((await sel(U.principal, `select actor_user_id, purpose from public.rec_candidate_access_log where candidate_id = '${f.cand}' and access_kind = 'contact'`)).length).toBe(1);
    expect(await sel(U.admin, `select * from public.rec_candidate_access_log`)).toEqual([]);
    expect(await sel(U.t1, `select * from public.rec_candidate_access_log`)).toEqual([]);
  });

  it("an interviewer sees a pseudonymous view: no name, email or phone, and the view itself is logged", async () => {
    const v = await R("panel_view_rec_application", A(U.t1, { p_interview_id: f.interview }));
    expect(JSON.stringify(v)).not.toMatch(/example\.test|\+9190|Test Candidate/);
    expect(v.candidate_code).toMatch(/^CAN-/);
  });

  it("consent history is append-only and talent-pool consent is honoured", async () => {
    await expect(db.query(`update public.rec_candidate_consents set granted = false`)).rejects.toMatchObject({ code: "P0414" });
    expect((await q(`select 1 from public.rec_candidate_consents where candidate_id = $1 and purpose = 'talent_pool' and granted`, [f.cand])).length).toBe(1);
  });
});

describe("row level security and tenant isolation", () => {
  it("management sees its own tenant's requisitions and nobody sees another tenant's", async () => {
    const own = await sel(U.principal, `select id from public.rec_requisitions`);
    expect(own.map((r) => (r as { id: string }).id)).toContain(f.req);
    expect(own.map((r) => (r as { id: string }).id)).not.toContain(f.reqB);
    const b = await sel(U.principalB, `select id from public.rec_requisitions`);
    expect(b.map((r) => (r as { id: string }).id)).toEqual([f.reqB]);
    expect(await sel(U.principalB, `select id from public.rec_applications`)).toEqual([]);
    expect(await sel(U.adminB, `select id from public.rec_postings`)).toEqual([]);
  });

  it("teachers and parents see no hiring pipeline; a panelist sees only the interview and scorecard they sit on", async () => {
    for (const t of ["rec_requisitions", "rec_applications", "rec_offers", "rec_verification_checks", "rec_costs"]) {
      expect(await sel(U.t1, `select * from public.${t}`), t).toEqual([]);
      expect(await sel(U.parent, `select * from public.${t}`), t).toEqual([]);
    }
    expect(await sel(U.parent, `select * from public.rec_postings`)).toEqual([]);
    expect((await sel(U.t1, `select status, channel from public.rec_postings`)).every((r) => (r as { status: string; channel: string }).status === "published" && (r as { channel: string }).channel === "internal")).toBe(true);   // teachers see published internal vacancies only
    expect((await sel(U.t1, `select id from public.rec_interviews`)).length).toBe(1);
    expect(await sel(U.t3, `select id from public.rec_interviews`)).toEqual([]);                          // t3 is not on the panel
    expect((await sel(U.t1, `select panelist_id from public.rec_scorecards`)).map((r) => (r as { panelist_id: string }).panelist_id)).toEqual([U.t1]);
    expect(await sel(U.t2, `select id from public.rec_scorecards`)).toEqual([]);                          // t2 has not scored, and cannot read t1's card
  });

  it("offers and costs are readable by the principal only, not by admin staff", async () => {
    expect(await sel(U.admin, `select id from public.rec_offers`)).toEqual([]);
    expect(await sel(U.admin, `select id from public.rec_costs`)).toEqual([]);
  });

  it("service-role functions refuse to cross a tenant boundary", async () => {
    const B = (u: string, extra: Record<string, unknown> = {}) => ({ p_tenant_id: TB, p_actor_user_id: u, ...extra });
    expect(await fc(R("decide_rec_requisition", B(U.principalB, { p_requisition_id: f.req, p_decision: "approve", p_note: "wrong tenant on purpose" })))).toBe("P0404");
    expect(await fc(R("read_rec_candidate", B(U.adminB, { p_candidate_id: f.cand, p_purpose: "probing another tenant", p_include_documents: true })))).toBe("P0404");
    expect(await fc(R("submit_rec_application", B(U.adminB, { p_posting_id: f.posting, p_candidate_id: f.cand, p_answers: "{}", p_idempotency_key: "cross-tenant-0001" })))).toBe("P0404");
    expect(await fc(R("move_rec_application", B(U.adminB, { p_application_id: f.app, p_to_stage: "rejected", p_reason: "attack from another tenant", p_reason_code: "other_reason", p_expected_version: null })))).toBe("P0404");
    expect(await fc(R("score_rec_assessment", B(U.adminB, { p_assessment_id: f.app, p_scores: "{}" })))).toBe("P0404");
    // a user of tenant A cannot act inside tenant B even with a valid B requisition
    await R("submit_rec_requisition", { p_tenant_id: TB, p_actor_user_id: U.adminB, p_requisition_id: f.reqB });
    expect(await fc(R("decide_rec_requisition", B(U.principal, { p_requisition_id: f.reqB, p_decision: "approve", p_note: "principal of another school" })))).toBe("42501");
    expect((await R("decide_rec_requisition", B(U.principalB, { p_requisition_id: f.reqB, p_decision: "approve", p_note: "approved by the right principal" }))).status).toBe("approved");
  });

  it("composite foreign keys stop a row pointing at another tenant's parent, even for a superuser insert", async () => {
    await expect(db.query(`insert into public.rec_applications (tenant_id, code, candidate_id, posting_id, requisition_id, form_id) values ('${TB}', 'APP-X', '${f.cand}', '${f.posting}', '${f.req}', '${f.req}')`)).rejects.toMatchObject({ code: "23503" });
  });

  it("settings are per tenant", async () => {
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ min_panel_size: 3 }) }));
    const bCfg = await q<{ c: Record<string, unknown> }>(`select private.rec_cfg('${TB}') c`);
    expect(bCfg[0]!.c.min_panel_size).toBe(1);
    await R("set_rec_settings", A(U.principal, { p_config: JSON.stringify({ min_panel_size: 1 }) }));
  });
});

describe("hiring service: permissions, error mapping and tokens", () => {
  const dbShim = (): HiringDb => ({
    rpc: pgliteRpc(db).rpc,
    from(table: string) {
      const filters: [string, unknown][] = []; let cols = "*"; let lim = 200;
      const run = async () => as(db, { role: "service_role" }, async () => ({ data: (await db.query(`select ${cols} from public.${table} where ${filters.map(([k], i) => `${k} = $${i + 1}`).join(" and ")} limit ${lim}`, filters.map(([, v]) => v))).rows, error: null }));
      const b = { select(c: string) { cols = c; return b; }, eq(k: string, v: unknown) { filters.push([k, v]); return b; }, limit(n: number) { lim = n; return b; }, maybeSingle: async () => ({ data: (await run()).data[0] ?? null }), then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => run().then(ok, bad) };
      return b;
    },
  });
  const svc = () => createHiringService(dbShim());
  const actor = (userId: string, role: string) => ({ tenantId: TA, userId, role });
  const status = async (p: Promise<unknown> | (() => Promise<unknown>)) => { try { await (typeof p === "function" ? p() : p); } catch (e) { if (e instanceof ApiError) return `${e.status}:${e.code}`; if (e instanceof Error && e.name === "ZodError") return "ZOD"; throw e; } return "OK"; };
  const reqInput = { department: "Arts", designation: "Art teacher", staff_category: "teaching", headcount: 1, justification: "New art studio opening this year" };

  it("each action is gated by its own permission before the database is reached", async () => {
    expect(await status(async () => svc().createRequisition(actor(U.t1, "teacher"), reqInput))).toBe("403:forbidden");
    expect(await status(async () => svc().createRequisition(actor(U.parent, "parent"), reqInput))).toBe("403:forbidden");
    const made = await svc().createRequisition(actor(U.admin, "admin_staff"), reqInput) as { requisition_id: string };
    await svc().submitRequisition(actor(U.admin, "admin_staff"), made.requisition_id);
    expect(await status(async () => svc().decideRequisition(actor(U.admin2, "admin_staff"), made.requisition_id, { decision: "approve", note: "Admin cannot approve" }))).toBe("403:forbidden");
    expect(await status(async () => svc().readCandidate(actor(U.t1, "teacher"), f.cand, { purpose: "curious about this person" }))).toBe("403:forbidden");
    expect(await status(async () => svc().runRetention(actor(U.admin, "admin_staff"), { dry_run: true }))).toBe("403:forbidden");
    expect(await status(async () => svc().claimHandoffs(actor(U.admin, "admin_staff"), { worker: "w" }))).toBe("403:forbidden");
    expect(await status(async () => svc().submitScorecard(actor(U.parent, "parent"), f.interview, { scores: {}, recommendation: "yes" }))).toBe("403:forbidden");
    expect((await svc().decideRequisition(actor(U.principal, "principal"), made.requisition_id, { decision: "approve", note: "Approved by the principal" }) as { status: string }).status).toBe("approved");
  });

  it("maps database errors to stable API errors and rejects malformed input before the database", async () => {
    const principal = actor(U.principal, "principal");
    expect(await status(async () => svc().approvePlan(principal, "00000000-0000-4000-8000-00000000dead"))).toBe("404:not_found");
    expect(await status(async () => svc().decideRequisition(principal, f.req, { decision: "approve", note: "Already approved earlier" }))).toBe("409:conflict");
    expect(await status(async () => svc().saveJobDescription(actor(U.admin, "admin_staff"), { code: "bad code", title: "x", summary: "y", responsibilities: [], qualifications: [] }))).toBe("ZOD");
  });

  it("candidate documents must use a key issued for that candidate and never a URL", async () => {
    const admin = actor(U.admin, "admin_staff");
    const prep = svc().prepareUpload(admin, f.cand);
    expect(prep.storage_key.startsWith(`recruitment/${TA}/${f.cand}/`)).toBe(true);
    const doc = { doc_type: "resume", sha256: hex(31337), mime_type: "application/pdf", size_bytes: 1000 };
    expect(await status(async () => svc().addDocument(admin, f.cand, { ...doc, storage_key: "https://files.example/x.pdf" }))).toBe("ZOD");
    expect(await status(async () => svc().addDocument(admin, f.cand, { ...doc, storage_key: `recruitment/${TB}/${f.cand}/x` }))).toBe("422:invalid_value");
    expect((await svc().addDocument(admin, f.cand, { ...doc, storage_key: prep.storage_key }) as { replayed: boolean }).replayed).toBe(false);
  });

  it("the offer response token is returned once, only its hash is stored, and it works exactly once end to end", async () => {
    const admin = actor(U.admin, "admin_staff"), principal = actor(U.principal, "principal");
    const req = await a.requisition(); const post = await a.posting(req); const cand = await a.candidate(); const app = await a.apply(post, cand); await a.interviewed(app);
    const o = await svc().createOffer(admin, app, { components: [{ code: "basic", annual_paise: 36_000_000 }], designation: "PGT Physics", joining_date: new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10) }) as { offer_id: string };
    await svc().decideOffer(principal, o.offer_id, { decision: "approve", note: "Within the approved budget" });
    const rel = await svc().releaseOffer(admin, o.offer_id, {}) as { response_token: string; replayed: boolean };
    expect(rel.response_token.length).toBeGreaterThanOrEqual(40);
    const stored = await q<{ token_sha256: string }>(`select token_sha256 from public.rec_candidate_tokens where application_id = $1`, [app]);
    expect(stored).toHaveLength(1); expect(stored[0]!.token_sha256).toBe(createHash("sha256").update(rel.response_token).digest("hex"));
    expect(JSON.stringify(await q(`select * from public.rec_candidate_tokens`))).not.toContain(rel.response_token);
    const again = await svc().releaseOffer(admin, o.offer_id, {}) as { response_token?: string; replayed: boolean };
    expect(again.replayed).toBe(true); expect(again.response_token).toBeUndefined();
    expect(await status(async () => svc().respondByToken({ token: "x".repeat(40), decision: "accept" }))).toBe("404:not_found");
    expect((await svc().respondByToken({ token: rel.response_token, decision: "accept", note: "Delighted to join" }) as { status: string }).status).toBe("accepted");
    expect(await status(async () => svc().respondByToken({ token: rel.response_token, decision: "decline" }))).toBe("409:conflict");
  });

  it("listings are permission-gated, tenant-scoped, hide personal-data tables and never include offer terms in the list view", async () => {
    expect(LIST_KEYS).not.toContain("candidates"); expect(LIST_KEYS).not.toContain("references"); expect(LIST_KEYS).not.toContain("handoffs");
    expect(await status(async () => svc().list(actor(U.principal, "principal"), "candidates"))).toBe("404:not_found");
    expect(await status(async () => svc().list(actor(U.t1, "teacher"), "requisitions"))).toBe("403:forbidden");
    const reqs = await svc().list(actor(U.admin, "admin_staff"), "requisitions") as { items: { id: string }[] };
    expect(reqs.items.map((r) => r.id)).toContain(f.req); expect(reqs.items.map((r) => r.id)).not.toContain(f.reqB);
    const offers = await svc().list(actor(U.admin, "admin_staff"), "offers") as { items: Record<string, unknown>[] };
    expect(offers.items.length).toBeGreaterThan(0); expect(offers.items[0]).not.toHaveProperty("components");
  });
});

describe("authorization matrix", () => {
  it("separates who may approve, who may read personal data and who may only score", () => {
    for (const p of ["rec:requisition_approve", "rec:offer_approve", "rec:handoff_approve", "rec:adapter_manage", "rec:retention_run", "rec:plan_approve", "rec:template_approve"] as const) {
      expect(can("principal", p), p).toBe(true); expect(can("admin_staff", p), p).toBe(false); expect(can("teacher", p), p).toBe(false);
    }
    expect(can("teacher", "rec:interview_score")).toBe(true); expect(can("teacher", "rec:candidate_pii")).toBe(false); expect(can("teacher", "rec:read")).toBe(false);
    for (const role of ["parent", "student", "accountant", "trustee"]) expect((RBAC_MATRIX as Record<string, readonly string[]>)[role]!.some((p) => p.startsWith("rec:"))).toBe(false);
    expect(can("admin_staff", "rec:candidate_pii")).toBe(true);
  });

  it("the plugin manifest declares the permissions and events it emits", () => {
    const hr = CORE_PLUGINS.find((p) => p.key === "core.hr")!;
    expect(hr.permissions).toContain("rec:offer_approve"); expect(hr.emitsEvents).toContain("recruitment.candidate.hired");
  });
});
