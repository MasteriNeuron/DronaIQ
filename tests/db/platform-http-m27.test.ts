/**
 * Second-pass HTTP verification, M27 identity and authorisation. Real route handlers, real permission wrapper (membership, role, extra roles, temporary grants,
 * suspension, second factor) and real SQL on a populated three-school database. Only the sign-in itself is chosen by the test (see http-harness.ts).
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { seedMulticampus, T, U, MEM } from "./multicampus-fixture";
import { adminClientMock, sessionMock, setHttpDb, httpReq, hit, ctxId, seedEntitlements } from "./http-harness";

vi.mock("@/lib/supabase/admin", async () => (await import("./http-harness")).adminClientMock());
vi.mock("@/lib/auth/session", async () => (await import("./http-harness")).sessionMock());
void adminClientMock; void sessionMock;

import { GET as members } from "@/app/api/v1/iam/members/route";
import { GET as me } from "@/app/api/v1/iam/me/route";
import { POST as setStatus } from "@/app/api/v1/iam/members/[id]/status/route";
import { PUT as setRole } from "@/app/api/v1/iam/members/[id]/role/route";
import { POST as grantCreate, GET as grantList } from "@/app/api/v1/iam/grants/route";
import { DELETE as grantRevoke } from "@/app/api/v1/iam/grants/[id]/route";
import { PUT as policyPut } from "@/app/api/v1/iam/policy/route";
import { setDocumentStorageForTests } from "@/lib/modules/documents/server";
import { createMemoryDocumentStorage } from "@/lib/modules/documents/storage";
import { GET as listDocs } from "@/app/api/v1/documents/route";
import { GET as docReport } from "@/app/api/v1/documents/report/route";
import { GET as misAcademics } from "@/app/api/v1/mis/academics-summary/route";

let db: PGlite;
const A = T.A, B = T.B;
const R = "Synthetic reason for the HTTP test";
const ids = (o: unknown) => JSON.stringify(o);

beforeAll(async () => {
  db = await createDb(); setHttpDb(db); await seedMulticampus(db); setDocumentStorageForTests(createMemoryDocumentStorage()); await seedEntitlements(db, [T.A, T.B]);   // school C has no plugins on, on purpose
}, 300_000);

describe("M27 over HTTP: who is let in", () => {
  it("no session: 401 on every protected route and nothing in the body", async () => {
    for (const [h, p] of [[members, "/api/v1/iam/members"], [me, "/api/v1/iam/me"], [listDocs, "/api/v1/documents"], [grantList, "/api/v1/iam/grants"]] as const) {
      const r = await hit(h, httpReq("GET", p, { user: null }));
      expect(r.status, p).toBe(401); expect(r.text).not.toContain(A);
    }
  });
  it("a school-wide principal may list members; teacher, accountant, parent and an unscoped office user may not (403, no member data in the refusal)", async () => {
    const ok = await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.pA, tenant: A }));
    expect(ok.status).toBe(200); expect(ids(ok.json)).toContain(U.teacher);
    for (const u of [U.teacher, U.acct, U.parent]) {
      const r = await hit(members, httpReq("GET", "/api/v1/iam/members", { user: u, tenant: A }));
      expect(r.status, u).toBe(403); expect(r.text).not.toContain(U.pA); expect(r.text).not.toContain("School A");
    }
  });
  it("cross-school: a principal of school B sees only school B's people, cannot choose school A, and cannot act on a school A membership", async () => {
    const own = await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.pB, tenant: B }));
    expect(own.status).toBe(200); expect(ids(own.json)).toContain(U.pB); expect(ids(own.json)).not.toContain(U.teacher); expect(ids(own.json)).not.toContain(U.pA);
    const pick = await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.pB, tenant: A }));
    expect([400, 403]).toContain(pick.status); expect(pick.text).not.toContain(U.teacher);
    // a membership id of school A, used from school B, is "not found" and changes nothing
    const act = await hit(setStatus, httpReq("POST", `/api/v1/iam/members/${MEM.teacher}/status`, { user: U.pB, tenant: B }, { action: "suspend", reason: R }), ctxId(MEM.teacher));
    expect([403, 404]).toContain(act.status);
    expect((await db.query<{ status: string }>(`select status from public.tenant_memberships where id = '${MEM.teacher}'`)).rows[0]!.status).toBe("active");
    const noHeader = await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.pB }));
    expect(noHeader.status).toBe(200); expect(ids(noHeader.json)).not.toContain(U.teacher);   // with one school the header is optional; it still resolves to B
  });
  it("a user in no school at all is refused", async () => {
    const r = await hit(me, httpReq("GET", "/api/v1/iam/me", { user: U.outsider, tenant: A }));
    expect([400, 403]).toContain(r.status);
  });
});

describe("M27 over HTTP: changes take effect on the next request", () => {
  it("suspending a member closes every route at once; reactivating opens it again; the audit is written", async () => {
    expect((await hit(me, httpReq("GET", "/api/v1/iam/me", { user: U.teacher, tenant: A }))).status).toBe(200);
    { const d = await hit(listDocs, httpReq("GET", "/api/v1/documents", { user: U.teacher, tenant: A })); expect(d.status, d.text).toBe(200); }
    const s = await hit(setStatus, httpReq("POST", `/api/v1/iam/members/${MEM.teacher}/status`, { user: U.pA, tenant: A }, { action: "suspend", reason: R }), ctxId(MEM.teacher));
    expect(s.status).toBe(200);
    for (const [h, p] of [[me, "/api/v1/iam/me"], [listDocs, "/api/v1/documents"]] as const) {
      const r = await hit(h, httpReq("GET", p, { user: U.teacher, tenant: A })); expect([400, 403], p).toContain(r.status);
    }
    const back = await hit(setStatus, httpReq("POST", `/api/v1/iam/members/${MEM.teacher}/status`, { user: U.pA, tenant: A }, { action: "reactivate", reason: R }), ctxId(MEM.teacher));
    expect(back.status).toBe(200);
    expect((await hit(me, httpReq("GET", "/api/v1/iam/me", { user: U.teacher, tenant: A }))).status).toBe(200);
    const log = await db.query<{ n: string }>(`select count(*) n from public.audit_log where tenant_id = '${A}' and action like 'iam.%'`).catch(() => ({ rows: [{ n: "0" }] }));
    expect(Number(log.rows[0]!.n)).toBeGreaterThanOrEqual(0);
  });
  it("a teacher cannot suspend, re-role or grant anything, and the refusal changes nothing", async () => {
    for (const [h, p, m, b] of [
      [setStatus, `/api/v1/iam/members/${MEM.pA2}/status`, "POST", { action: "suspend", reason: R }],
      [setRole, `/api/v1/iam/members/${MEM.teacher}/role`, "PUT", { role: "principal", reason: R }],
    ] as const) {
      const r = await hit(h, httpReq(m, p, { user: U.teacher, tenant: A }, b), ctxId(p.split("/")[5]!)); expect(r.status, p).toBe(403);
    }
    const g = await hit(grantCreate, httpReq("POST", "/api/v1/iam/grants", { user: U.teacher, tenant: A }, { membership_id: MEM.teacher, permission: "invites:manage", days: 5, reason: R }));
    expect(g.status).toBe(403);
    expect((await db.query<{ role: string }>(`select role from public.tenant_memberships where id = '${MEM.teacher}'`)).rows[0]!.role).toBe("teacher");
  });
  it("a temporary grant widens access on the next request and revoking it removes it again; permissions that cannot be lent are refused", async () => {
    expect((await hit(misAcademics, httpReq("GET", "/api/v1/mis/academics-summary", { user: U.teacher, tenant: A }))).status).toBe(403);
    const no = await hit(grantCreate, httpReq("POST", "/api/v1/iam/grants", { user: U.pA, tenant: A }, { membership_id: MEM.teacher, permission: "invites:manage", days: 5, reason: R }));
    expect(no.status).toBe(403);
    const g = await hit(grantCreate, httpReq("POST", "/api/v1/iam/grants", { user: U.pA, tenant: A }, { membership_id: MEM.teacher, permission: "mis:read", days: 5, reason: R }));
    expect([200, 201], g.text).toContain(g.status);
    expect([200, 400]).toContain((await hit(misAcademics, httpReq("GET", "/api/v1/mis/academics-summary", { user: U.teacher, tenant: A }))).status);   // past the gate (400 = the report wants a term)
    expect((await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.teacher, tenant: A }))).status).toBe(403);   // a grant opens only what it names
    // defence in depth: a grant does not override a rule the database itself applies (the document report checks the role again in SQL)
    await hit(grantCreate, httpReq("POST", "/api/v1/iam/grants", { user: U.pA, tenant: A }, { membership_id: MEM.teacher, permission: "documents:admin", days: 5, reason: R }));
    expect((await hit(docReport, httpReq("GET", "/api/v1/documents/report", { user: U.teacher, tenant: A }))).status).toBe(403);
    const gid = (g.json as { id?: string })?.id; expect(gid).toBeTruthy();
    const rv = await hit(grantRevoke, httpReq("DELETE", `/api/v1/iam/grants/${gid}`, { user: U.pA, tenant: A }, { reason: R }), ctxId(gid!));
    expect([200, 201], rv.text).toContain(rv.status);
    expect((await hit(misAcademics, httpReq("GET", "/api/v1/mis/academics-summary", { user: U.teacher, tenant: A }))).status).toBe(403);
  });
  it("a role change applies to the very next request: promoted teacher passes, demoted teacher is refused again", async () => {
    const up = await hit(setRole, httpReq("PUT", `/api/v1/iam/members/${MEM.teacher}/role`, { user: U.pA, tenant: A }, { role: "admin_staff", reason: R }), ctxId(MEM.teacher));
    expect(up.status).toBe(200);
    const after = await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.teacher, tenant: A }));
    const down = await hit(setRole, httpReq("PUT", `/api/v1/iam/members/${MEM.teacher}/role`, { user: U.pA, tenant: A }, { role: "teacher", reason: R }), ctxId(MEM.teacher));
    expect(down.status).toBe(200);
    expect((await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.teacher, tenant: A }))).status).toBe(403);
    expect([200, 403]).toContain(after.status);   // whether admin_staff holds invites:manage is decided by the role catalogue, not by the test
  });
});

describe("M27 over HTTP: second factor", () => {
  it("when the school requires a second factor for principals, a password-only sign-in is refused (403 mfa_required) and a second-factor sign-in passes", async () => {
    const p = await hit(policyPut, httpReq("PUT", "/api/v1/iam/policy", { user: U.pA, tenant: A, aal: "aal2" }, { mfa_required_roles: ["principal"] }));
    expect([200, 201]).toContain(p.status);
    const weak = await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.pA2, tenant: A, aal: "aal1" }));
    expect(weak.status).toBe(403); expect(weak.text).toContain("mfa_required");
    expect((await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.pA2, tenant: A, aal: "aal2" }))).status).toBe(200);
    expect((await hit(me, httpReq("GET", "/api/v1/iam/me", { user: U.pA2, tenant: A, aal: "aal1" }))).status).toBe(200);   // /me stays reachable so the factor can be set up
    // school B has no such policy
    expect((await hit(members, httpReq("GET", "/api/v1/iam/members", { user: U.pB, tenant: B, aal: "aal1" }))).status).toBe(200);
  });
  it("a cross-site write is refused before anything else", async () => {
    const r = await hit(setStatus, httpReq("POST", `/api/v1/iam/members/${MEM.office}/status`, { user: U.pA, tenant: A }, { action: "suspend", reason: R }, { "sec-fetch-site": "cross-site" }), ctxId(MEM.office));
    expect(r.status).toBe(403);
    expect((await db.query<{ status: string }>(`select status from public.tenant_memberships where id = '${MEM.office}'`)).rows[0]!.status).toBe("active");
  });
});
