import { describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ZodError } from "zod";
import { ApiError } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createComplianceService } from "@/lib/modules/compliance/service";
vi.mock("server-only", () => ({}));

/** The compliance service and its routes, with the database replaced by a recorder. A pass proves request shapes, session-supplied identity, the refusal mapping and route guards, not database rules (those are in the database tests). */
const U = "11111111-1111-4111-8111-111111111111", T = "22222222-2222-4222-8222-222222222222", ID = "33333333-3333-4333-8333-333333333333", ID2 = "44444444-4444-4444-8444-444444444444";
const actor = { tenantId: T, userId: U };
function rec(data: unknown = { ok: true }) {
  const calls: Array<{ fn: string; args: Record<string, unknown> }> = [];
  const db: Rpc = { rpc: (fn, args = {}) => { calls.push({ fn, args }); return Promise.resolve({ data, error: null }); } };
  return { db, calls, svc: createComplianceService(db) };
}
const evidence = { title: "Fire certificate", source_kind: "m25_document", document_id: ID, provenance: "Issued by the fire office", idempotency_key: "evidence-key-0001" };
const obligation = { code: "FIRE-01", title: "Fire licence", category: "safety", idempotency_key: "obligation-key-01" };

describe("identity comes from the session, never from the request", () => {
  it("every call carries the session's school and person; a body cannot name another school, person or actor", async () => {
    const { svc, calls } = rec();
    await svc.createObligation(actor, obligation); await svc.obligations(actor, {});
    expect(calls[0]).toMatchObject({ fn: "cmp_obligation_create_v1", args: { p_tenant_id: T, p_actor_id: U, p_idempotency_key: "obligation-key-01" } });
    expect(calls[1]).toMatchObject({ fn: "cmp_obligations_v1", args: { p_tenant_id: T, p_actor_id: U } });
    for (const run of [
      () => svc.createObligation(actor, { ...obligation, tenant_id: ID }), () => svc.createObligation(actor, { ...obligation, created_by: ID2 }), () => svc.createEvidence(actor, { ...evidence, submitted_by: ID2 }),
      () => svc.assignDuty(actor, { user_id: ID, role: "reviewer", granted_by: ID2 }), () => svc.reviewEvidence(actor, ID, { decision: "approved", reason: "Looks right", reviewer_user_id: ID2 }),
      () => svc.approveAssessment(actor, ID, { statement: "Approved", approved_by: ID2 }), () => svc.actionVerify(actor, ID, { effectiveness: "effective", note: "Checked", verified_by: ID2 }),
    ]) await expect((async () => run())()).rejects.toThrow();
    expect(calls).toHaveLength(2);
  });
});

describe("shapes are validated before the database is reached", () => {
  it("refuses bad bodies, ids and values", async () => {
    const { svc, calls } = rec();
    const bad: Array<() => Promise<unknown>> = [
      () => svc.createObligation(actor, { ...obligation, code: "bad code!" }), () => svc.createObligation(actor, { ...obligation, level: "campus" }), () => svc.createObligation(actor, { ...obligation, level: "school", campus_id: ID }),
      () => svc.createObligation(actor, { ...obligation, idempotency_key: "short" }), () => svc.createObligation(actor, { ...obligation, next_due_on: "next week" }), () => svc.createObligation(actor, { ...obligation, frequency: "hourly" }),
      () => svc.obligationStatus(actor, ID, { to: "expired" }), () => svc.obligationStatus(actor, ID, { to: "overdue" }), () => svc.obligationStatus(actor, ID, { to: "certified" }),
      () => svc.createEvidence(actor, { ...evidence, document_id: undefined }), () => svc.createEvidence(actor, { ...evidence, source_kind: "module_reference" }), () => svc.createEvidence(actor, { ...evidence, source_kind: "manual_statement", document_id: undefined }),
      () => svc.createEvidence(actor, { ...evidence, source_kind: "module_reference", source_module: "M34", source_ref_type: "itm_asset", source_ref_id: ID, document_id: undefined }),
      () => svc.createEvidence(actor, { ...evidence, classification: "diary" }), () => svc.reviewEvidence(actor, ID, { decision: "verified", reason: "Looks right" }), () => svc.reviewEvidence(actor, ID, { decision: "approved", reason: "ok" }),
      () => svc.linkEvidence(actor, ID, {}), () => svc.linkEvidence(actor, ID, { standard_id: ID, obligation_id: ID2 }), () => svc.evidenceList(actor, { limit: "9999" }), () => svc.evidenceDocument(actor, ID, { version_no: "0" }),
      () => svc.createFramework(actor, { code: "x", name: "Framework" }), () => svc.createFramework(actor, { code: "FW-1", name: "Framework", scoring_mode: "magic" }), () => svc.addStandard(actor, ID, { level: "chapter", code: "A", title: "Chapter" }),
      () => svc.setScopes(actor, ID, { scopes: [{}] }), () => svc.setScoreLevels(actor, ID, { levels: Array.from({ length: 13 }, (_, i) => ({ value: i, label: "L" })) }), () => svc.returnVersion(actor, ID, { reason: "no" }),
      () => svc.createAssessment(actor, { template_id: ID, title: "ab", idempotency_key: "assess-key-0001" }), () => svc.createTemplate(actor, { name: "Template", kind: "audit", version_id: ID }), () => svc.respondItem(actor, ID, { score: -1 }),
      () => svc.reviewItem(actor, ID, { decision: "approve" }), () => svc.createFinding(actor, { kind: "complaint", severity: "high", title: "Title here", idempotency_key: "finding-key-001" }),
      () => svc.createFinding(actor, { kind: "gap", severity: "severe", title: "Title here", idempotency_key: "finding-key-001" }), () => svc.createAction(actor, ID, { kind: "corrective", title: "Do it", target_on: "2026-12-31" }),
      () => svc.actionProgress(actor, ID, { percent: 100 }), () => svc.actionVerify(actor, ID, { effectiveness: "great", note: "Checked well" }), () => svc.actionVerify(actor, ID, { effectiveness: "effective", note: "x" }),
      () => svc.createRisk(actor, { title: "A risk", category: "safety", owner_user_id: ID, likelihood: 6, impact: 2, idempotency_key: "risk-key-00001" }), () => svc.createRisk(actor, { title: "A risk", category: "safety", owner_user_id: ID, likelihood: 2, impact: 2, residual_likelihood: 1, idempotency_key: "risk-key-00001" }),
      () => svc.decideRisk(actor, ID, { decision: "waived", note: "Not a decision" }), () => svc.updateRisk(actor, ID, { status: "accepted" }), () => svc.linkRisk(actor, ID, { finding_id: ID, obligation_id: ID2 }),
      () => svc.calendar(actor, { from: "soon", to: "later" }), () => svc.report(actor, { kind: "certification" }), () => svc.report(actor, { kind: "readiness", export: "yes" }), () => svc.compareAssessments(actor, { a: ID }),
      () => svc.auditTrail(actor, { limit: "9999" }), () => svc.recordExternal(actor, ID, { outcome: "accredited" }), () => svc.signoff(actor, { ref_type: "evidence", ref_id: ID, level: "campus", statement: "Signed off" }),
      () => svc.updateSubmission(actor, ID, { status: "submitted_by_system" }), () => svc.sourceSummary(actor, "M34", { campus_id: "nope" }),
    ];
    for (const run of bad) await expect((async () => run())()).rejects.toBeInstanceOf(ZodError);
    expect(calls).toHaveLength(0);
  });
  it("accepts well-formed requests and sends only declared fields", async () => {
    const { svc, calls } = rec();
    await svc.updateObligation(actor, ID, { title: "Renamed licence", expected_version: 3 });
    await svc.reviewEvidence(actor, ID, { decision: "approved", reason: "Certificate is current", expected_version: 2 });
    await svc.actionVerify(actor, ID, { effectiveness: "effective", note: "Drill held and logged", expected_version: 4 });
    await svc.report(actor, { kind: "readiness", campus_id: ID, days: "45" });
    await svc.calendar(actor, { from: "2026-12-01", to: "2026-12-31" });
    expect(calls[0]).toMatchObject({ fn: "cmp_obligation_update_v1", args: { p_obligation_id: ID, p: { title: "Renamed licence" }, p_expected_version: 3 } });
    expect((calls[0]!.args as { p: Record<string, unknown> }).p).not.toHaveProperty("expected_version");
    expect(calls[1]).toMatchObject({ fn: "cmp_evidence_review_v1", args: { p_evidence_id: ID, p_decision: "approved", p_reason: "Certificate is current", p_expected_version: 2 } });
    expect(calls[2]).toMatchObject({ fn: "cmp_action_verify_v1", args: { p_action_id: ID, p: { effectiveness: "effective" }, p_expected_version: 4 } });
    expect(calls[3]).toMatchObject({ fn: "cmp_report_v1", args: { p_kind: "readiness", p: { campus_id: ID, days: 45 } } });
    expect((calls[3]!.args as { p: Record<string, unknown> }).p).not.toHaveProperty("kind");
    expect(calls[4]).toMatchObject({ fn: "cmp_calendar_v1", args: { p_from: "2026-12-01", p_to: "2026-12-31", p_campus_id: null } });
  });
});

describe("a refused decision is one plain 403 that says nothing about why", () => {
  it("maps denied to 403 without echoing the reason, for publication, review, approval, sign-off, verification, decisions and export", async () => {
    const { svc } = rec({ denied: "self_approval" });
    for (const run of [
      () => svc.publishVersion(actor, ID), () => svc.reviewEvidence(actor, ID, { decision: "approved", reason: "Looks right" }), () => svc.approveAssessment(actor, ID, { statement: "Approved by me" }),
      () => svc.signoff(actor, { ref_type: "assessment", ref_id: ID, level: "campus", statement: "Signed off", campus_id: ID2 }), () => svc.actionVerify(actor, ID, { effectiveness: "effective", note: "Checked well" }),
      () => svc.closeFinding(actor, ID, { note: "All actions verified" }), () => svc.decideRisk(actor, ID, { decision: "accepted", note: "Residual risk is tolerable" }), () => svc.report(actor, { kind: "findings", export: "true" }),
      () => svc.assignDuty(actor, { user_id: ID2, role: "compliance_admin" }), () => svc.sourceSummary(actor, "M34", {}), () => svc.obligationStatus(actor, ID, { to: "compliant", note: "Evidence reviewed" }),
    ]) {
      const e = await (async () => run())().then(() => null, (x) => x);
      expect(e).toBeInstanceOf(ApiError); expect((e as ApiError).status).toBe(403); expect(String((e as ApiError).message)).not.toMatch(/self|approval|review|conflict|denied|excluded/i);
    }
  });
  it("passes an ordinary result through", async () => {
    const { svc } = rec({ id: ID, status: "draft" });
    expect(await svc.evidence(actor, ID)).toEqual({ id: ID, status: "draft" });
  });
});

describe("the service layer stays inside its boundary", () => {
  it("the source has no logging, no direct tables, no regulator, provider or messaging calls", () => {
    for (const f of ["service.ts", "http.ts", "schemas.ts"]) {
      const src = readFileSync(join(process.cwd(), "lib", "modules", "compliance", f), "utf8");
      expect(src, f).not.toMatch(/console\.|fetch\(|\.from\(|process\.env|sendgrid|twilio|msg91|smtp|cbse|naac|nabet|iso9001/i);
    }
  });
  it("no request shape carries a secret, an authority submission or a certification claim", () => {
    const src = readFileSync(join(process.cwd(), "lib", "modules", "compliance", "schemas.ts"), "utf8").replace(/\/\*\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(src).not.toMatch(/\b(password|passcode|api_key|token|secret|certified|accredited|accreditation_granted|submit_to_authority)\s*:/i);
  });
});

describe("every compliance route is behind a signed-in school member and takes nothing from the caller's identity", () => {
  const files: string[] = [];
  (function walk(d: string) { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (n === "route.ts") files.push(p); } })(join(process.cwd(), "app", "api", "v1", "compliance"));
  it("has the routes, each wrapped in tenantRoute with the gate and no direct database access", () => {
    expect(files.length).toBeGreaterThanOrEqual(75);
    let handlers = 0;
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const exported = src.match(/^export const (GET|POST|PATCH|PUT|DELETE) = /gm) ?? [];
      const wrapped = src.match(/tenantRoute(<[^>]*>)?\(CMP_PERM, PLUGIN,/g) ?? [];
      expect(exported.length, f).toBe(wrapped.length); handlers += exported.length;
      expect(src, f).not.toMatch(/createAdminClient|from\(|\.rpc\(|tenant_id|tenantId:|userId:/);
    }
    expect(handlers).toBeGreaterThanOrEqual(90);
  });
  it("there is no bulk export or download route, no public route, and no route that submits to an authority", () => {
    const rel = files.map((f) => f.slice(join(process.cwd(), "app", "api", "v1").length));
    for (const f of rel) expect(f).not.toMatch(/download|public|certif|accredit-|submit-to|regulator/i);
  });
  it("the cron route refuses an unauthenticated call", async () => {
    vi.stubEnv("CRON_SECRET", "test-cron-secret-value-0001");
    const { GET } = await import("@/app/api/cron/compliance/route");
    expect((await GET(new Request("http://localhost/api/cron/compliance"))).status).toBe(401);
    expect((await GET(new Request("http://localhost/api/cron/compliance", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
  });
});
