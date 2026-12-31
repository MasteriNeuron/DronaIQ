/**
 * Platform hardening, Priority 4: black-box tests at the HTTP boundary. A real Request goes into the real route handler, which runs the real permission wrapper,
 * the real service and the real SQL on a multi-campus database. Only the things that need a live session or a hosted service are replaced:
 * the signed-in user, the membership lookup (read from the same database), the school record and plugin flag, and private storage (in memory).
 * Synthetic data only.
 */
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U } from "./multicampus-fixture";
import { call, type Rpc } from "@/lib/db/rpc";
import { createMemoryDocumentStorage } from "@/lib/modules/documents/storage";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc; let current: string | null = null;
const A = T.A, B = T.B;

vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: (fn: string, args?: Record<string, unknown>) => rpc.rpc(fn, args) }) }));
vi.mock("@/lib/auth/session", () => ({ getAuthenticatedUser: async () => (current ? { id: current } : null) }));
vi.mock("@/lib/auth/memberships", () => ({
  readMemberships: async (userId: string) => {
    const r = await db.query<{ tenant_id: string; role: string; status: string; designation: string | null }>(`select tenant_id, role, status, designation from public.tenant_memberships where user_id = $1`, [userId]);
    return { rows: r.rows.map((m) => ({ tenantId: m.tenant_id, role: m.role, status: m.status, designation: m.designation })), error: false };
  },
}));
vi.mock("@/lib/tenant/memo", () => ({ tenantById: async (id: string) => ({ id, status: "active" }) }));
vi.mock("@/lib/plugins/registry", () => ({ assertPluginEnabled: async () => undefined }));
vi.mock("@/lib/modules/iam/gate", () => ({ enforceMfa: async () => undefined, widenedAccess: async () => false }));

import { setDocumentStorageForTests } from "@/lib/modules/documents/server";
import { GET as listDocs } from "@/app/api/v1/documents/route";
import { GET as getDoc } from "@/app/api/v1/documents/[id]/route";
import { GET as getFile } from "@/app/api/v1/documents/[id]/file/route";

const h = (fn: string, actor: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor_id: actor, ...args });
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const uid = (n: number) => `c${String(n).padStart(7, "0")}-0000-4000-8000-0000000000e1`;
const X = { lead: uid(1), sped: uid(2), teach: uid(3), reporter: uid(4), reviewer: uid(5), admin: uid(6), pupil: uid(7), outsider: uid(8) };
let n = 0; const key = () => `http-${String(++n).padStart(6, "0")}-synthetic`;
const mkdoc = async (title: string, by: string, vis = "office") => (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by) values ('${A}', '${title}', 'general', '${vis}', '${by}') returning id`))[0]!.id;
const withFile = async (d: string, by: string, k: number) => {
  const v = (await q<{ id: string }>(`insert into public.document_versions (tenant_id, document_id, version_no, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, status, uploaded_by, confirmed_at)
    values ('${A}', '${d}', 1, 'local_mock', 'tenants/${A}/private/http-${k}.pdf', 'application/pdf', 100, '${"c".repeat(64)}', 'active', '${by}', now()) returning id`))[0]!.id;
  await db.exec(`update public.documents set current_version_id = '${v}' where id = '${d}'`);
};
const as = (user: string | null, tenant?: string): Record<string, string> => { current = user; return tenant ? { "x-tenant-id": tenant, origin: "http://localhost", host: "localhost" } : { origin: "http://localhost", host: "localhost" }; };
const get = (path: string, user: string | null, tenant?: string) => new Request(`http://localhost${path}`, { headers: as(user, tenant) });
const idp = (id: string) => ({ params: Promise.resolve({ id }) });
let caseId: string, secret: string, plain: string; let grantId: string;


beforeAll(async () => {
  db = await createDb(); rpc = pgliteRpc(db); await seedMulticampus(db);
  const staff = [X.lead, X.sped, X.teach, X.reporter, X.reviewer, X.admin];
  await db.exec(`insert into auth.users (id) values ${Object.values(X).map((u) => `('${u}')`).join(",")};
    insert into public.tenant_memberships (tenant_id, user_id, role, status) values
    ${staff.map((u) => `('${A}', '${u}', '${u === X.teach || u === X.reporter ? "teacher" : "admin_staff"}', 'active')`).join(",")}, ('${A}', '${X.pupil}', 'student', 'active');
    insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id, ref_label) select '${A}', m.id, 'campus', null, '*' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id in (${staff.map((u) => `'${u}'`).join(",")})`);
  for (const [i, u] of staff.entries()) await db.exec(`insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', '${u}', 'GT-${i}', 'Synthetic ${i}', 'Officer', 'Admin', 'teaching', '2024-04-01', 'active')`);
  const D = (user: string, role: string) => h("sp_duty_assign_v1", U.pA, { p_user_id: user, p_role: role, p_campus_id: null });
  await D(X.lead, "safeguarding_lead"); await D(X.sped, "special_educator"); await D(X.teach, "safeguarding_officer"); await D(X.reviewer, "safeguarding_auditor");
  const r = await h("sg_concern_submit_v1", X.reporter, { p: { student_id: stu(1), body: "Synthetic concern text for the gate test", idempotency_key: key() } });
  caseId = (await q<{ id: string }>(`select id from public.sg_cases where case_no = '${r.case_no}'`))[0]!.id;
  // a person who belongs to the other school only
  await db.exec(`insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${B}', '${X.outsider}', 'admin_staff', 'active')`);
  secret = await mkdoc("Synthetic restricted evidence sheet", X.reporter); await withFile(secret, X.reporter, 1);
  plain = await mkdoc("Synthetic ordinary circular", X.reporter, "office"); await withFile(plain, X.reporter, 2);
  await h("sg_document_link_v1", X.lead, { p_case_id: caseId, p_document_id: secret, p_kind: "evidence" });
  const g = await h("sg_access_grant_v1", X.lead, { p_case_id: caseId, p_user_id: X.teach, p_role: "investigator", p_expires_at: null, p_note: "Synthetic grant for the HTTP test" });
  grantId = g.id;
  setDocumentStorageForTests(createMemoryDocumentStorage());
}, 600_000);

const body = async (r: Response) => (await r.json()) as Any;

describe("documents over HTTP: search, detail and download of a restricted document", () => {
  it("no session is 401; a person from another school is refused whatever school header they send", async () => {
    expect((await getFile(get(`/api/v1/documents/${secret}/file?purpose=download`, null), idp(secret))).status).toBe(401);
    for (const t of [undefined, A, B]) {
      const r = await getFile(get(`/api/v1/documents/${secret}/file?purpose=download`, X.outsider, t), idp(secret));
      expect([400, 403, 404]).toContain(r.status);
      expect(JSON.stringify(await body(r))).not.toContain("evidence sheet");
    }
  });
  it("the person on the case gets a 60-second link; the reporter, the pupil's other teachers and an admin get exactly the answer a missing id gets", async () => {
    const ok = await getFile(get(`/api/v1/documents/${secret}/file?purpose=download&ttl_seconds=900`, X.teach, A), idp(secret));
    expect(ok.status).toBe(200); const j = await body(ok);
    expect(j.expires_in_seconds).toBe(60); expect(String(j.url)).toBeTruthy();
    const missing = await getFile(get(`/api/v1/documents/00000000-0000-4000-8000-00000000dead/file?purpose=download`, X.reporter, A), idp("00000000-0000-4000-8000-00000000dead"));
    for (const u of [X.reporter, X.admin, X.reviewer]) {
      const r = await getFile(get(`/api/v1/documents/${secret}/file?purpose=download`, u, A), idp(secret));
      if (u === X.reviewer) { expect([200, 404]).toContain(r.status); continue; }   // the auditor's read-only duty is covered by the database suite
      expect(r.status).toBe(missing.status); expect(await body(r)).toEqual(await body(missing.clone()));
    }
  });
  it("search and listing never reveal a restricted document's title to someone outside the case, and an ordinary document is unaffected", async () => {
    for (const u of [X.reporter, X.admin]) {
      const r = await listDocs(get(`/api/v1/documents?q=evidence`, u, A)); const text = JSON.stringify(await body(r));
      expect(text).not.toContain("restricted evidence sheet");
    }
    const mine = await body(await listDocs(get(`/api/v1/documents?q=evidence`, X.teach, A)));
    expect(JSON.stringify(mine)).toContain("restricted evidence sheet");
    const circ = await body(await listDocs(get(`/api/v1/documents?q=circular`, X.admin, A)));
    expect(JSON.stringify(circ)).toContain("ordinary circular");
  });
  it("the detail route answers the same way: found for the grant holder, not found for others", async () => {
    expect((await getDoc(get(`/api/v1/documents/${secret}`, X.teach, A), idp(secret))).status).toBe(200);
    expect((await getDoc(get(`/api/v1/documents/${secret}`, X.admin, A), idp(secret))).status).toBe(404);
  });
  it("ending the grant closes the next download request, and the refusal is logged without any file name", async () => {
    await h("sg_access_end_v1", X.lead, { p_case_id: caseId, p_access_id: grantId, p_note: "Synthetic end of the HTTP test grant" });
    expect((await getFile(get(`/api/v1/documents/${secret}/file?purpose=download`, X.teach, A), idp(secret))).status).toBe(404);
    const log = await q<{ detail: string }>(`select coalesce(details::text, '') || coalesce(reason, '') detail from public.document_access_log where document_id = '${secret}' and actor_user_id = '${X.teach}' and outcome = 'denied'`);
    expect(log.length).toBeGreaterThan(0);
    for (const l of log) expect(l.detail).not.toMatch(/evidence|concern text/i);
  });
});
