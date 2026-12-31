/**
 * Platform hardening, Priority P0: M25 must honour the parent record that restricts a document (M34 safeguarding cases and support records).
 * Synthetic data only. Decisions are read through M25's own functions (private.doc_decide and docs_get_v1), the same ones that serve file access.
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { seedMulticampus, T, U, C } from "./multicampus-fixture";
import { call, type Rpc } from "@/lib/db/rpc";
import { createDocumentsService } from "@/lib/modules/documents/service";
import { createMemoryDocumentStorage } from "@/lib/modules/documents/storage";

type Any = ReturnType<typeof JSON.parse>;
let db: PGlite, rpc: Rpc;
const A = T.A;
const h = (fn: string, actor: string, args: Record<string, unknown> = {}) => call<Any>(rpc, fn, { p_tenant_id: A, p_actor_id: actor, ...args });
const q = async <R = Record<string, unknown>>(sql: string) => (await db.query<R>(sql)).rows;
const stu = (n: number) => `a${String(n).padStart(7, "0")}-0000-4000-8000-0000000000f1`;
const uid = (n: number) => `c${String(n).padStart(7, "0")}-0000-4000-8000-0000000000e1`;
const X = { lead: uid(1), sped: uid(2), teach: uid(3), reporter: uid(4), reviewer: uid(5), admin: uid(6), pupil: uid(7) };
let n = 0; const key = () => `gate-${String(++n).padStart(6, "0")}-synthetic`;
const decide = async (user: string, doc: string, action: string) => (await q<{ r: Any }>(`select private.doc_decide('${A}', '${user}', '${doc}', '${action}') r`))[0]!.r;
const allowed = async (user: string, doc: string, action: string) => (await decide(user, doc, action)).allowed === true;
const mkdoc = async (title: string, by: string, vis = "office") => (await q<{ id: string }>(`insert into public.documents (tenant_id, title, category, visibility, created_by) values ('${A}', '${title}', 'general', '${vis}', '${by}') returning id`))[0]!.id;
let caseId: string, doc: string;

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
  doc = await mkdoc("Synthetic case evidence", X.reporter);
}, 600_000);

describe("a document that is not linked to a restricted record behaves exactly as before", () => {
  it("M25's own rules still decide: owner, role holders and a principal keep access; a teacher without a share does not", async () => {
    const d = await mkdoc("Plain office note", X.reporter);
    expect(await allowed(X.reporter, d, "download")).toBe(true); expect(await allowed(U.pA, d, "download")).toBe(true); expect(await allowed(X.admin, d, "view")).toBe(true);
    expect((await q<{ r: unknown }>(`select private.doc_parent_gate('${A}', '${X.teach}', '${d}', 'view') r`))[0]!.r).toBeNull();
  });
});

describe("a safeguarding case document is reachable only through the case", () => {
  it("before the link M25 allows the uploader and a principal; after the link only case access counts", async () => {
    expect(await allowed(X.reporter, doc, "download")).toBe(true); expect(await allowed(U.pA, doc, "download")).toBe(true);
    await h("sg_document_link_v1", X.lead, { p_case_id: caseId, p_document_id: doc, p_kind: "evidence" });
    for (const who of [X.reporter, U.pA, X.admin, X.teach, X.sped, X.pupil]) for (const a of ["view", "download", "manage", "share"]) expect(await allowed(who, doc, a), `${who} ${a}`).toBe(false);
    expect(await allowed(X.lead, doc, "download")).toBe(true); expect(await allowed(X.lead, doc, "manage")).toBe(true); expect(await allowed(X.lead, doc, "share")).toBe(false);
  });
  it("M25's file and read functions give the same answer: found for the lead, not found for everyone else, and the refusal is logged", async () => {
    expect((await h("docs_get_v1", X.lead, { p_document_id: doc })).found).toBe(true);
    for (const who of [U.pA, X.reporter, X.admin]) expect((await h("docs_get_v1", who, { p_document_id: doc })).found, who).toBe(false);
    expect((await h("docs_file_authorize_v1", U.pA, { p_document_id: doc, p_version_no: null, p_purpose: "download" })).found).toBe(false);
    expect((await q(`select 1 from public.document_access_log where document_id = '${doc}' and outcome = 'denied'`)).length).toBeGreaterThan(0);
    const ids = (await h("docs_list_v1", U.pA, { p_filters: { limit: 200 } })).items.map((i: Any) => i.id); expect(ids).not.toContain(doc);
  });
  it("granting access opens the document and ending it closes it on the next request; a reviewer can read but not manage", async () => {
    const g = await h("sg_access_grant_v1", X.lead, { p_case_id: caseId, p_user_id: X.teach, p_role: "investigator", p_expires_at: null, p_note: "Synthetic grant" });
    expect(await allowed(X.teach, doc, "download")).toBe(true); expect(await allowed(X.teach, doc, "manage")).toBe(true);
    await h("sg_access_end_v1", X.lead, { p_case_id: caseId, p_access_id: g.id, p_note: "Synthetic end" });
    expect(await allowed(X.teach, doc, "download")).toBe(false);
    await h("sg_access_grant_v1", X.lead, { p_case_id: caseId, p_user_id: X.reviewer, p_role: "reviewer", p_expires_at: null, p_note: "Synthetic review" });
    expect(await allowed(X.reviewer, doc, "view")).toBe(true); expect(await allowed(X.reviewer, doc, "download")).toBe(true); expect(await allowed(X.reviewer, doc, "manage")).toBe(false);
  });
  it("sharing the document through M25 cannot widen access", async () => {
    const d = await mkdoc("Shared then bound", X.reporter);
    await db.exec(`insert into public.document_shares (tenant_id, document_id, grantee_user_id, can_download, expires_at, created_by) values ('${A}', '${d}', '${X.teach}', true, now() + interval '1 day', '${X.reporter}')`);
    expect(await allowed(X.teach, d, "download")).toBe(true);
    await h("sg_document_link_v1", X.lead, { p_case_id: caseId, p_document_id: d, p_kind: "attachment" });
    expect(await allowed(X.teach, d, "download")).toBe(false);
  });
});

describe("a support record document is reachable only by those who can manage that record", () => {
  it("the special educator can; a principal, the uploader and an unrelated teacher cannot", async () => {
    const p = await h("sup_profile_save_v1", X.sped, { p: { student_id: stu(2), support_summary: "Synthetic summary." } });
    const d = await mkdoc("Synthetic assessment", X.reporter);
    expect(await allowed(U.pA, d, "download")).toBe(true);
    await h("sup_document_link_v1", X.sped, { p_ref_type: "profile", p_ref_id: p.id, p_document_id: d, p_kind: "assessment" });
    expect(await allowed(X.sped, d, "download")).toBe(true);
    for (const who of [U.pA, X.reporter, X.teach, X.admin, X.pupil]) expect(await allowed(who, d, "download"), who).toBe(false);
    expect(await allowed(X.sped, d, "share")).toBe(false);
  });
});

describe("the gate is closed to clients", () => {
  it("no client role may execute it", async () => {
    const r = await q<{ a: boolean; b: boolean }>(`select has_function_privilege('anon', 'private.doc_parent_gate(uuid,uuid,uuid,text)', 'execute') a, has_function_privilege('authenticated', 'private.doc_parent_gate(uuid,uuid,uuid,text)', 'execute') b`);
    expect(r[0]).toEqual({ a: false, b: false });
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
// Adversarial cases requested for the safeguarding document path: break-glass, the named person, another campus, guessed ids, and the life of a signed link.
// ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------
describe("break-glass, the named person, other campuses and guessed ids", () => {
  const newCase = async (reporter = X.reporter) => {
    const r = await h("sg_concern_submit_v1", reporter, { p: { student_id: stu(3), body: "Synthetic second concern for adversarial tests", idempotency_key: key() } });
    const id = (await q<{ id: string }>(`select id from public.sg_cases where case_no = '${r.case_no}'`))[0]!.id;
    const d = await mkdoc("Synthetic second evidence", reporter);
    await h("sg_document_link_v1", X.lead, { p_case_id: id, p_document_id: d, p_kind: "evidence" });
    return { id, d };
  };
  it("break-glass opens exactly one case, read-only, until it expires; it never opens another case and never allows manage or share", async () => {
    const other = await newCase();
    expect(await allowed(U.pA, doc, "view")).toBe(false);
    const bg = await h("sg_breakglass_request_v1", U.pA, { p_case_id: caseId, p_reason: "Synthetic urgent justification for the test", p_hours: 1, p_idempotency_key: key() });
    expect(bg.id).toBeTruthy();
    expect(await allowed(U.pA, doc, "view")).toBe(true); expect(await allowed(U.pA, doc, "download")).toBe(true);
    expect(await allowed(U.pA, doc, "manage")).toBe(false); expect(await allowed(U.pA, doc, "share")).toBe(false);
    expect(await allowed(U.pA, other.d, "download")).toBe(false);                      // another case stays closed
    expect((await h("docs_file_authorize_v1", U.pA, { p_document_id: doc, p_version_no: 1, p_purpose: "download" })).found).toBe(false);   // history is for those who manage
    await db.exec(`update public.sg_breakglass set expires_at = now() - interval '1 minute' where id = '${bg.id}'`);
    expect(await allowed(U.pA, doc, "view")).toBe(false); expect(await allowed(U.pA, doc, "download")).toBe(false);
  });
  it("the reporter and the person the concern is about cannot request break-glass or open the case", async () => {
    const { id, d } = await newCase();
    await expect(h("sg_breakglass_request_v1", X.reporter, { p_case_id: id, p_reason: "Synthetic reporter wants to see the case", p_hours: 1, p_idempotency_key: key() })).rejects.toMatchObject({ code: "42501" });
    await db.exec(`update public.sg_cases set subject_user_id = '${X.lead}' where id = '${id}'`);          // the lead is now the person named
    expect(await allowed(X.lead, d, "view")).toBe(false); expect(await allowed(X.lead, d, "download")).toBe(false);
    expect((await h("docs_get_v1", X.lead, { p_document_id: d })).found).toBe(false);
  });
  it("a safeguarding lead of another campus cannot open this campus's case document; a guessed id answers exactly like a missing one", async () => {
    const north = uid(40);
    await db.exec(`insert into auth.users (id) values ('${north}');
      insert into public.tenant_memberships (tenant_id, user_id, role, status) values ('${A}', '${north}', 'admin_staff', 'active');
      insert into public.membership_scopes (tenant_id, membership_id, kind, ref_id) select '${A}', m.id, 'campus', '${C.north}' from public.tenant_memberships m where m.tenant_id = '${A}' and m.user_id = '${north}';
      insert into public.staff_profiles (tenant_id, user_id, employee_code, full_name, designation, department, staff_category, joining_date, status) values ('${A}', '${north}', 'GT-N', 'Synthetic North', 'Officer', 'Admin', 'teaching', '2024-04-01', 'active')`);
    await h("sp_duty_assign_v1", U.pA, { p_user_id: north, p_role: "safeguarding_lead", p_campus_id: C.north });
    const { d } = await newCase();
    expect(await allowed(north, d, "view")).toBe(false);
    const missing = await h("docs_get_v1", north, { p_document_id: "00000000-0000-4000-8000-00000000dead" });
    const guessed = await h("docs_get_v1", north, { p_document_id: d });
    expect(guessed).toEqual(missing);
  });
});

describe("the signed link for a restricted document is short, and a revoked person cannot obtain another", () => {
  it("the link lives 60 seconds (an ordinary document keeps its 5 to 15 minutes); after revocation the next request is refused", async () => {
    const svc = createDocumentsService(rpc, createMemoryDocumentStorage());
    const mkVersion = async (d: string, n: number) => {
      const v = (await q<{ id: string }>(`insert into public.document_versions (tenant_id, document_id, version_no, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, status, uploaded_by, confirmed_at)
        values ('${A}', '${d}', 1, 'local_mock', 'tenants/${A}/private/syn-${n}-${++seqk}.pdf', 'application/pdf', 100, '${"a".repeat(64)}', 'active', '${X.reporter}', now()) returning id`))[0]!.id;
      await db.exec(`update public.documents set current_version_id = '${v}' where id = '${d}'`);
    };
    const plain = await mkdoc("Plain with file", X.reporter); await mkVersion(plain, 1);
    const restricted = await mkdoc("Restricted with file", X.reporter); await mkVersion(restricted, 2);
    const g = await h("sg_access_grant_v1", X.lead, { p_case_id: caseId, p_user_id: X.teach, p_role: "investigator", p_expires_at: null, p_note: "Synthetic grant for link test" });
    await h("sg_document_link_v1", X.lead, { p_case_id: caseId, p_document_id: restricted, p_kind: "evidence" });
    const asTeach = { tenantId: A, userId: X.teach }, asReporter = { tenantId: A, userId: X.reporter };
    expect((await svc.fileUrl(asReporter, plain, { purpose: "download", ttlSeconds: 900 })).expires_in_seconds).toBe(900);
    expect((await svc.fileUrl(asTeach, restricted, { purpose: "download", ttlSeconds: 900 })).expires_in_seconds).toBe(60);
    await h("sg_access_end_v1", X.lead, { p_case_id: caseId, p_access_id: g.id, p_note: "Synthetic end of link test" });
    await expect(svc.fileUrl(asTeach, restricted, { purpose: "download" })).rejects.toBeTruthy();
    const log = await q<{ n: string }>(`select count(*) n from public.document_access_log where document_id = '${restricted}' and actor_user_id = '${X.teach}' and outcome = 'denied'`);
    expect(Number(log[0]!.n)).toBeGreaterThan(0);
  });
});
describe("a document opened through an M18 attachment link gets the same short signed link and is checked again at every open", () => {
  it("60-second link for a restricted document; an ordinary one keeps its length; ending the access stops the next open", async () => {
    const svc = createDocumentsService(rpc, createMemoryDocumentStorage());
    const mk = async (title: string, n: number) => {
      const d = await mkdoc(title, X.reporter);
      const v = (await q<{ id: string }>(`insert into public.document_versions (tenant_id, document_id, version_no, storage_provider, storage_key, mime_type, size_bytes, sha256_hash, status, uploaded_by, confirmed_at)
        values ('${A}', '${d}', 1, 'local_mock', 'tenants/${A}/private/att-${n}-${++seqk}.pdf', 'application/pdf', 100, '${"b".repeat(64)}', 'active', '${X.reporter}', now()) returning id`))[0]!.id;
      await db.exec(`update public.documents set current_version_id = '${v}' where id = '${d}'`);
      return d;
    };
    const plain = await mk("Attachment plain", 1), restricted = await mk("Attachment restricted", 2);
    const g = await h("sg_access_grant_v1", X.lead, { p_case_id: caseId, p_user_id: X.teach, p_role: "investigator", p_expires_at: null, p_note: "Synthetic grant for attachment test" });
    const asTeach = { tenantId: A, userId: X.teach };
    const t1 = await svc.issueAttachment({ tenantId: A, userId: X.reporter }, plain, { recipient_user_id: X.teach, ttl_hours: 1, max_uses: 5, grant_access: true });
    expect((await svc.openAttachment(asTeach, t1.token)) as { ok: boolean; expires_in_seconds?: number }).toMatchObject({ ok: true });
    // the link was sent while the document was still an ordinary one; it is then attached to the case, and the open must follow the new rule
    const t2 = await svc.issueAttachment({ tenantId: A, userId: X.reporter }, restricted, { recipient_user_id: X.teach, ttl_hours: 1, max_uses: 5, grant_access: true });
    await h("sg_document_link_v1", X.lead, { p_case_id: caseId, p_document_id: restricted, p_kind: "evidence" });
    const o = (await svc.openAttachment(asTeach, t2.token)) as { ok: boolean; expires_in_seconds?: number };
    expect(o.ok).toBe(true); expect(o.expires_in_seconds).toBe(60);
    await h("sg_access_end_v1", X.lead, { p_case_id: caseId, p_access_id: g.id, p_note: "Synthetic end of attachment test" });
    expect(await svc.openAttachment(asTeach, t2.token)).toMatchObject({ ok: false, reason: "access_withdrawn" });
  });
});
let seqk = 0;
