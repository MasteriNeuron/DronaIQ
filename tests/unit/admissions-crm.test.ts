import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Rpc } from "@/lib/db/rpc";
import { RpcError } from "@/lib/db/rpc";
import * as s from "@/lib/modules/admissions-crm/schemas";
import { failClosedPorts, type AdmissionsPorts } from "@/lib/modules/admissions-crm/ports";
import { createAdmissionsCrmService } from "@/lib/modules/admissions-crm/service";
import { createAdmissionsWorkers } from "@/lib/modules/admissions-crm/workers";
import { ENDPOINTS, matchEndpoint } from "@/lib/modules/admissions-crm/routes";
import { hashApplicantToken, newApplicantToken } from "@/lib/modules/admissions-crm/token";
import { ApiError, errorResponse } from "@/lib/api/errors";

const A = { tenantId: "80000000-0000-0000-0000-00000000000a", userId: "00000000-0000-0000-0000-00000000a4a2" };
const ID = "11111111-1111-4111-8111-111111111111";
type Call = { fn: string; args: Record<string, unknown> };
function fake(responses: Record<string, unknown> = {}) {
  const calls: Call[] = [];
  const db: Rpc = { rpc: async (fn, args = {}) => { calls.push({ fn, args }); const r = responses[fn]; if (r instanceof Error) return { data: null, error: { code: (r as RpcError).code, message: r.message } }; return { data: r ?? null, error: null }; } };
  return { db, calls };
}

describe("schemas", () => {
  it("rejects unknown fields and bad phones on enquiries", () => {
    expect(() => s.leadCreate.parse({ parent_name: "A B", phone: "98765", extra: 1 })).toThrow();
    expect(() => s.leadCreate.parse({ parent_name: "A B", phone: "+919876543210" })).not.toThrow();
  });
  it("needs exactly one primary guardian", () => {
    const g = (p: boolean) => ({ relationship: "mother", full_name: "A B", phone: "+919876543210", is_primary: p });
    expect(() => s.applicationData.parse({ guardians: [g(true), g(true)] })).toThrow();
    expect(() => s.applicationData.parse({ guardians: [g(false)] })).toThrow();
    expect(() => s.applicationData.parse({ guardians: [g(true)] })).not.toThrow();
  });
  it("merit weights must add up to 100 and tie-breakers are a fixed list", () => {
    const c = (w: number) => ({ components: [{ assessment_id: ID, weight: w }] });
    expect(() => s.meritCriteria.parse(c(60))).toThrow();
    expect(() => s.meritCriteria.parse(c(100))).not.toThrow();
    expect(() => s.meritCriteria.parse({ ...c(100), tie_breakers: ["luck"] })).toThrow();
  });
  it("only known approval actions pass", () => {
    expect(() => s.approvalRequest.parse({ action: "delete_everything", reason: "x" })).toThrow();
    expect(() => s.approvalRequest.parse({ action: "approve_admission", reason: "x" })).not.toThrow();
  });
  it("erasure must name a lead or an application", () => { expect(() => s.eraseInput.parse({ reason: "x" })).toThrow(); expect(() => s.eraseInput.parse({ lead: ID, reason: "x" })).not.toThrow(); });
  it("a link token has a fixed shape", () => { expect(s.applicantToken.safeParse(newApplicantToken()).success).toBe(true); expect(s.applicantToken.safeParse("short").success).toBe(false); expect(s.applicantToken.safeParse("a".repeat(43) + "/").success).toBe(false); });
});

describe("applicant link tokens", () => {
  it("are unique, 256-bit and stored only as a SHA-256", () => {
    const t = newApplicantToken(), u = newApplicantToken();
    expect(t).not.toBe(u);
    expect(hashApplicantToken(t)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashApplicantToken(t)).not.toContain(t);
  });
  it("issue sends only the hash to the database and returns the token once", async () => {
    const { db, calls } = fake({ admission_applicant_access_issue: { expires_at: "x" } });
    const r = await createAdmissionsCrmService(db).applicantLinkIssue(A, ID, {});
    const sent = calls[0]!.args;
    expect(JSON.stringify(sent)).not.toContain(r.token);
    expect(sent.p_token_hash).toBe(hashApplicantToken(r.token));
    expect(sent.p_ttl_hours).toBe(72);
  });
  it("the family routes hash the token and reject malformed ones before any database call", async () => {
    const { db, calls } = fake({ admission_applicant_get: { application_no: "APP/27/00001" } });
    const svc = createAdmissionsCrmService(db);
    await expect(svc.applicantGet(A.tenantId, "bad")).rejects.toThrow();
    expect(calls).toHaveLength(0);
    const t = newApplicantToken();
    await svc.applicantGet(A.tenantId, t);
    expect(calls[0]!.args).toEqual({ p_tenant: A.tenantId, p_token_hash: hashApplicantToken(t) });
  });
  it("an unknown link is a 404, never a data leak", async () => {
    const { db } = fake({ admission_applicant_get: null });
    await expect(createAdmissionsCrmService(db).applicantGet(A.tenantId, newApplicantToken())).rejects.toMatchObject({ status: 404 });
  });
});

describe("fail-closed ports", () => {
  it("every default edge reports unavailable", async () => {
    const p = failClosedPorts();
    expect(await p.documents.check({ tenantId: "t", documentRef: ID })).toEqual({ state: "source_unavailable" });
    expect(await p.payments.createOrder({ tenantId: "t", chargeId: ID, amountPaise: 100, reference: "r" })).toEqual({ state: "source_unavailable" });
    expect(await p.payments.verify({ tenantId: "t", orderRef: "o" })).toEqual({ state: "source_unavailable" });
    expect(await p.sis.enrol({ tenantId: "t", idempotencyKey: "k", handoff: {} as never })).toEqual({ state: "source_unavailable" });
    expect(await p.comms.send({ tenantId: "t", templateKey: "x", applicationId: null, leadId: null, params: {}, idempotencyKey: "k" })).toEqual({ state: "source_unavailable" });
    expect([p.documents.contract, p.payments.contract, p.sis.contract, p.comms.contract]).toEqual(["documents.reference.v1", "fees.application_fee.v1", "sis.admission_handoff.v1", "comms.template_send.v1"]);
  });
  it("a document cannot be attached without Module 25 and never reaches the database", async () => {
    const { db, calls } = fake();
    await expect(createAdmissionsCrmService(db).docAttach(A, ID, ID, { document_ref: ID })).rejects.toMatchObject({ status: 503 });
    expect(calls).toHaveLength(0);
  });
  it("a quarantined or missing document is refused", async () => {
    const ports: AdmissionsPorts = { ...failClosedPorts(), documents: { contract: "documents.reference.v1", check: async () => ({ state: "quarantined" }) } };
    const { db, calls } = fake();
    await expect(createAdmissionsCrmService(db, ports).docAttach(A, ID, ID, { document_ref: ID })).rejects.toMatchObject({ status: 422 });
    expect(calls).toHaveLength(0);
  });
  it("an available document is attached", async () => {
    const ports: AdmissionsPorts = { ...failClosedPorts(), documents: { contract: "documents.reference.v1", check: async () => ({ state: "available" }) } };
    const { db, calls } = fake({ admission_doc_attach: "uploaded" });
    expect(await createAdmissionsCrmService(db, ports).docAttach(A, ID, ID, { document_ref: ID })).toBe("uploaded");
    expect(calls[0]!.fn).toBe("admission_doc_attach");
  });
  it("the fee charge stays pending without Module 11 and says so", async () => {
    const { db, calls } = fake({ admission_fee_charge_create: { charge_id: ID, status: "pending", amount_paise: 50000, created: true } });
    const r = await createAdmissionsCrmService(db).feeCharge(A, ID, "idem-12345");
    expect(r.order).toBe("unavailable");
    expect(calls.map((c) => c.fn)).toEqual(["admission_fee_charge_create"]);
  });
  it("with Module 11 the order reference is recorded on the charge", async () => {
    const ports: AdmissionsPorts = { ...failClosedPorts(), payments: { contract: "fees.application_fee.v1", createOrder: async () => ({ state: "created", orderRef: "order_X" }), verify: async () => ({ state: "pending" }) } };
    const { db, calls } = fake({ admission_fee_charge_create: { charge_id: ID, status: "pending", amount_paise: 50000, created: true } });
    const r = await createAdmissionsCrmService(db, ports).feeCharge(A, ID, "idem-12345");
    expect(r).toMatchObject({ order: "created", order_ref: "order_X" });
    expect(calls[1]).toMatchObject({ fn: "admission_fee_order_set", args: { p_order_ref: "order_X" } });
  });
});

describe("workers", () => {
  const handoff = { id: ID, tenant_id: A.tenantId, application_id: ID, idempotency_key: "handoff:x", payload: { contract: "sis.admission_handoff.v1" } };
  it("with no Module 3 a hand-off is retried, never completed", async () => {
    const { db, calls } = fake({ admission_handoff_claim: [handoff] });
    const r = await createAdmissionsWorkers(db, failClosedPorts()).handoffs();
    expect(r).toMatchObject({ claimed: 1, enrolled: 0, unavailable: 1 });
    expect(calls.map((c) => c.fn)).toEqual(["admission_handoff_claim", "admission_handoff_fail"]);
    expect(calls[1]!.args.p_permanent).toBe(false);
  });
  it("a confirmed student completes the hand-off exactly with the student id", async () => {
    const ports: AdmissionsPorts = { ...failClosedPorts(), sis: { contract: "sis.admission_handoff.v1", enrol: async () => ({ state: "enrolled", studentId: "stu-1" }) } };
    const { db, calls } = fake({ admission_handoff_claim: [handoff] });
    expect(await createAdmissionsWorkers(db, ports).handoffs()).toMatchObject({ enrolled: 1 });
    expect(calls[1]).toMatchObject({ fn: "admission_handoff_complete", args: { p_student: "stu-1" } });
  });
  it("a rejected hand-off is dead, not retried", async () => {
    const ports: AdmissionsPorts = { ...failClosedPorts(), sis: { contract: "sis.admission_handoff.v1", enrol: async () => ({ state: "rejected", reason: "duplicate admission number" }) } };
    const { db, calls } = fake({ admission_handoff_claim: [handoff] });
    await createAdmissionsWorkers(db, ports).handoffs();
    expect(calls[1]!.args).toMatchObject({ p_permanent: true });
  });
  it("a port that throws leaves the row to retry and does not stop the batch", async () => {
    const ports: AdmissionsPorts = { ...failClosedPorts(), sis: { contract: "sis.admission_handoff.v1", enrol: async () => { throw new Error("boom"); } } };
    const { db, calls } = fake({ admission_handoff_claim: [handoff, { ...handoff, id: "22222222-2222-4222-8222-222222222222" }] });
    expect(await createAdmissionsWorkers(db, ports).handoffs()).toMatchObject({ claimed: 2, retried: 2 });
    expect(calls.filter((c) => c.fn === "admission_handoff_fail")).toHaveLength(2);
  });
  it("messages with no Module 18 are retried and nothing is marked sent", async () => {
    const m = { id: ID, tenant_id: A.tenantId, application_id: ID, lead_id: null, template_key: "admission_offer", params: {}, idempotency_key: "k" };
    const { db, calls } = fake({ admission_comms_claim: [m] });
    expect(await createAdmissionsWorkers(db, failClosedPorts()).messages()).toMatchObject({ claimed: 1, sent: 0, retried: 1 });
    expect(calls[1]!.args).toMatchObject({ p_outcome: "retry" });
  });
});

describe("staff route table", () => {
  it("has no duplicate method and path pair", () => {
    const keys = ENDPOINTS.map((e) => `${e.method} ${e.pattern}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("approver actions need the enrolment permission and everyday actions the manage permission", () => {
    const need = (m: string, p: string) => ENDPOINTS.find((e) => e.method === m && e.pattern === p)!.permission;
    for (const [m, p] of [["PUT", "form"], ["POST", "form/:id/publish"], ["PUT", "seats"], ["PUT", "settings"], ["POST", "approvals/:id/decide"], ["POST", "merit-lists/:id/publish"], ["POST", "merit-lists/:id/allocate"], ["POST", "applications/:id/enrolment-approval"], ["POST", "privacy/erase"], ["PUT", "sources"], ["POST", "applications/:id/fee-waiver"]] as const) expect(need(m, p)).toBe("admissions:enroll");
    for (const [m, p] of [["GET", "leads"], ["POST", "leads"], ["POST", "applications"], ["POST", "applications/:id/submit"], ["POST", "applications/:id/offers"]] as const) expect(need(m, p)).toBe("admissions:manage");
  });
  it("ids in the path must be UUIDs, and other methods on a known path are refused", () => {
    expect(matchEndpoint("GET", ["leads", ID])).toMatchObject({ params: [ID] });
    expect(matchEndpoint("GET", ["leads", "1; drop table"])).toBeNull();
    expect(matchEndpoint("DELETE", ["leads", ID])).toBe("method_not_allowed");
    expect(matchEndpoint("GET", ["nothing"])).toBeNull();
    expect(matchEndpoint("GET", ["leads", ID, "assign"])).toBe("method_not_allowed");
  });
  it("every endpoint is reachable by its own pattern", () => {
    for (const e of ENDPOINTS) { const segs = e.pattern.split("/").map((p) => (p.startsWith(":") ? ID : p)); const hit = matchEndpoint(e.method, segs); expect(hit && hit !== "method_not_allowed" && hit.endpoint === e).toBe(true); }
  });
});

describe("error mapping", () => {
  it("maps database states to safe responses", async () => {
    const r = async (code: string) => errorResponse(new RpcError("f", code, "secret detail"));
    expect((await r("P0403")).status).toBe(403);
    expect((await r("P0404")).status).toBe(404);
    expect((await r("P0409")).status).toBe(409);
    expect((await r("P0413")).status).toBe(409);
    expect((await r("22023")).status).toBe(422);
    const body = await (await r("P0409")).text();
    expect(body).not.toContain("secret");
    expect(errorResponse(new ApiError(503, "documents_unavailable")).status).toBe(503);
  });
});

describe("source hygiene", () => {
  const files = ["app/api/v1/admissions-crm/[...path]/route.ts", "app/api/public/[tenantSlug]/admissions/application/route.ts", "app/api/cron/admissions/route.ts", "lib/modules/admissions-crm/service.ts", "lib/modules/admissions-crm/workers.ts", "lib/modules/admissions-crm/runtime.ts"];
  it("never mentions GateIQ, infrastructure vendors, or sets preview flags", () => {
    for (const f of files) { const t = readFileSync(f, "utf8"); expect(t).not.toMatch(/gateiq|DQ_UI_FIXTURES|AIRA_PREVIEW|supabase\.co|milesweb/i); }
  });
  it("the family route reads the token from a header and never from the URL", () => {
    const t = readFileSync("app/api/public/[tenantSlug]/admissions/application/route.ts", "utf8");
    expect(t).toContain('"x-applicant-token"');
    expect(t).not.toMatch(/searchParams|req\.url/);
    expect(t).toContain("isSameOriginWrite");
    expect(t).toContain("findServablePublicTenant");
  });
  it("the cron route is secret-protected", () => { expect(readFileSync("app/api/cron/admissions/route.ts", "utf8")).toContain("cronAuthorized"); });
  it("nothing exposes payment verification without authentication", () => {
    for (const f of files) expect(readFileSync(f, "utf8")).not.toMatch(/export (async )?function (GET|POST|PUT)[^]*recordVerifiedPayment/);
    expect(ENDPOINTS.some((e) => /payment/.test(e.pattern))).toBe(false);
  });
});
