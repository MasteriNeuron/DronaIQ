import type { Permission } from "@/lib/auth/rbac";
import type { AdmissionsCrmService } from "./service";
import type { Actor } from "../academics/service";

/**
 * The staff API as data: one row per endpoint with the permission it needs. Approver-only actions need `admissions:enroll`; the database
 * still decides (principal role, maker-checker), so this is the outer gate, not the only one.
 */
export interface Call { svc: AdmissionsCrmService; actor: Actor; body: unknown; q: URLSearchParams; p: string[]; idem: string }
export interface Endpoint { method: "GET" | "POST" | "PUT" | "DELETE"; pattern: string; permission: Permission; status?: number; run(c: Call): Promise<unknown> }

const M: Permission = "admissions:manage", E: Permission = "admissions:enroll";
const page = (q: URLSearchParams) => ({ limit: Math.min(200, Math.max(1, Number(q.get("limit") ?? 50) || 50)), offset: Math.max(0, Number(q.get("offset") ?? 0) || 0) });
const filters = (q: URLSearchParams, keys: string[]) => Object.fromEntries(keys.map((k) => [k, q.get(k) ?? undefined]).filter(([, v]) => v));

export const ENDPOINTS: Endpoint[] = [
  { method: "GET", pattern: "dashboard", permission: M, run: (c) => c.svc.dashboard(c.actor.tenantId, c.q.get("session") ?? undefined) },
  // enquiries
  { method: "GET", pattern: "leads", permission: M, run: (c) => c.svc.leadList(c.actor.tenantId, filters(c.q, ["stage", "source", "assigned_to", "q", "overdue"]), page(c.q)) },
  { method: "POST", pattern: "leads", permission: M, status: 201, run: (c) => c.svc.leadCreate(c.actor, c.idem, c.body) },
  { method: "GET", pattern: "leads/:id", permission: M, run: (c) => c.svc.leadGet(c.actor.tenantId, c.p[0]!) },
  { method: "POST", pattern: "leads/:id/assign", permission: M, run: (c) => c.svc.leadAssign(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "leads/:id/lost", permission: M, run: (c) => c.svc.leadLost(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "leads/:id/followups", permission: M, status: 201, run: async (c) => ({ id: await c.svc.followupCreate(c.actor, c.p[0]!, c.body) }) },
  { method: "POST", pattern: "leads/:id/calls", permission: M, status: 201, run: async (c) => ({ id: await c.svc.callLog(c.actor, c.p[0]!, c.body) }) },
  { method: "POST", pattern: "followups/:id/complete", permission: M, run: async (c) => ({ status: await c.svc.followupComplete(c.actor, c.p[0]!, c.body) }) },
  { method: "POST", pattern: "duplicates/:id/resolve", permission: M, run: (c) => c.svc.duplicateResolve(c.actor, c.p[0]!, c.body) },
  { method: "PUT", pattern: "sources", permission: E, run: async (c) => ({ id: await c.svc.sourceSave(c.actor, c.body) }) },
  { method: "PUT", pattern: "counsellors", permission: E, run: async (c) => { await c.svc.counsellorSave(c.actor, c.body); return { ok: true }; } },
  // form and applications
  { method: "GET", pattern: "form", permission: M, run: (c) => c.svc.formCurrent(c.actor.tenantId) },
  { method: "PUT", pattern: "form", permission: E, run: (c) => c.svc.formSave(c.actor, c.body) },
  { method: "POST", pattern: "form/:id/publish", permission: E, run: (c) => c.svc.formPublish(c.actor, c.p[0]!) },
  { method: "POST", pattern: "applications", permission: M, status: 201, run: (c) => c.svc.applicationStart(c.actor, c.body) },
  { method: "GET", pattern: "applications/:id", permission: M, run: (c) => c.svc.applicationGet(c.actor.tenantId, c.p[0]!) },
  { method: "PUT", pattern: "applications/:id", permission: M, run: async (c) => { await c.svc.applicationSave(c.actor, c.p[0]!, c.body); return { ok: true }; } },
  { method: "POST", pattern: "applications/:id/submit", permission: M, run: (c) => c.svc.applicationSubmit(c.actor, c.p[0]!) },
  { method: "POST", pattern: "applications/:id/transition", permission: M, run: (c) => c.svc.applicationTransition(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "applications/:id/applicant-link", permission: M, status: 201, run: (c) => c.svc.applicantLinkIssue(c.actor, c.p[0]!, c.body) },
  { method: "DELETE", pattern: "applications/:id/applicant-link", permission: M, run: async (c) => ({ revoked: await c.svc.applicantLinkRevoke(c.actor, c.p[0]!) }) },
  // approvals (checker acts with the approver permission)
  { method: "POST", pattern: "applications/:id/approvals", permission: M, status: 201, run: (c) => c.svc.approvalRequest(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "approvals/:id/decide", permission: E, run: (c) => c.svc.approvalDecide(c.actor, c.p[0]!, c.body) },
  // documents
  { method: "PUT", pattern: "document-requirements", permission: E, run: async (c) => ({ id: await c.svc.requirementSave(c.actor, c.body) }) },
  { method: "POST", pattern: "applications/:id/documents/generate", permission: M, run: async (c) => ({ created: await c.svc.docsGenerate(c.actor, c.p[0]!) }) },
  { method: "GET", pattern: "applications/:id/documents", permission: M, run: (c) => c.svc.docsList(c.actor.tenantId, c.p[0]!) },
  { method: "POST", pattern: "applications/:id/documents/:req/attach", permission: M, run: async (c) => ({ status: await c.svc.docAttach(c.actor, c.p[0]!, c.p[1]!, c.body) }) },
  { method: "POST", pattern: "applications/:id/documents/:req/verify", permission: M, run: async (c) => ({ status: await c.svc.docVerify(c.actor, c.p[0]!, c.p[1]!, c.body) }) },
  { method: "POST", pattern: "applications/:id/documents/:req/waive", permission: E, run: async (c) => ({ status: await c.svc.docWaive(c.actor, c.p[0]!, c.p[1]!, c.body) }) },
  // assessments and merit
  { method: "PUT", pattern: "assessments", permission: E, run: async (c) => ({ id: await c.svc.assessmentSave(c.actor, c.body) }) },
  { method: "POST", pattern: "assessments/:id/bookings", permission: M, status: 201, run: (c) => c.svc.assessmentBook(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "bookings/:id/score", permission: M, run: (c) => c.svc.assessmentScore(c.actor, c.p[0]!, c.body) },
  { method: "PUT", pattern: "merit-policies", permission: E, run: (c) => c.svc.policySave(c.actor, c.body) },
  { method: "POST", pattern: "merit-policies/:id/publish", permission: E, run: (c) => c.svc.policyPublish(c.actor, c.p[0]!) },
  { method: "POST", pattern: "merit-policies/:id/generate", permission: M, status: 201, run: (c) => c.svc.meritGenerate(c.actor, c.p[0]!) },
  { method: "GET", pattern: "merit-lists/:id", permission: M, run: (c) => c.svc.meritGet(c.actor.tenantId, c.p[0]!) },
  { method: "POST", pattern: "merit-lists/:id/publish", permission: E, run: (c) => c.svc.meritPublish(c.actor, c.p[0]!) },
  { method: "POST", pattern: "merit-lists/:id/allocate", permission: E, run: (c) => c.svc.allocate(c.actor, c.p[0]!, c.body) },
  // seats, offers, fees, hand-off, privacy
  { method: "PUT", pattern: "seats", permission: E, run: (c) => c.svc.seatsSet(c.actor, c.body) },
  { method: "PUT", pattern: "settings", permission: E, run: (c) => c.svc.settingsSave(c.actor, c.body) },
  { method: "POST", pattern: "applications/:id/offers", permission: M, status: 201, run: (c) => c.svc.offerMake(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "applications/:id/offer-response", permission: M, run: (c) => c.svc.offerRespond(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "applications/:id/fee-charge", permission: M, status: 201, run: (c) => c.svc.feeCharge(c.actor, c.p[0]!, c.idem) },
  { method: "POST", pattern: "applications/:id/fee-waiver", permission: E, run: (c) => c.svc.feeWaive(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "applications/:id/enrolment-approval", permission: E, run: (c) => c.svc.enrolmentApprove(c.actor, c.p[0]!, c.body) },
  { method: "POST", pattern: "privacy/erase", permission: E, run: (c) => c.svc.erase(c.actor, c.body) },
];

/** Finds the endpoint for a method and path. Path ids must look like ids, so a crafted segment can never reach another row of the table. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function matchEndpoint(method: string, segments: string[]): { endpoint: Endpoint; params: string[] } | "method_not_allowed" | null {
  let pathHit = false;
  for (const e of ENDPOINTS) {
    const parts = e.pattern.split("/");
    if (parts.length !== segments.length) continue;
    const params: string[] = [];
    const ok = parts.every((p, i) => (p.startsWith(":") ? (UUID.test(segments[i]!) ? (params.push(segments[i]!.toLowerCase()), true) : false) : p === segments[i]));
    if (!ok) continue;
    pathHit = true;
    if (e.method === method) return { endpoint: e, params };
  }
  return pathHit ? "method_not_allowed" : null;
}
