import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./harness";
import { pgliteRpc } from "./rpcAdapter";
import { createDocumentsService, hashToken } from "@/lib/modules/documents/service";
import { createMemoryDocumentStorage, magicMatches } from "@/lib/modules/documents/storage";
import { bulkCreateRequests, bulkIssue } from "@/lib/modules/documents/bulk";
import { createDocumentSchema, beginUploadSchema } from "@/lib/modules/documents/schemas";
import type { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";
import { ApiError } from "@/lib/api/errors";

const TA = "00000000-0000-4000-8000-0000000000a1";
const TB = "00000000-0000-4000-8000-0000000000b1";
const P = "10000000-0000-4000-8000-0000000000a1", CLERK = "10000000-0000-4000-8000-0000000000a2", PARENT = "10000000-0000-4000-8000-0000000000c1", PB = "10000000-0000-4000-8000-0000000000b1";
const S1 = "20000000-0000-4000-8000-000000000001";
const A = { tenantId: TA, userId: P }, CL = { tenantId: TA, userId: CLERK }, PA = { tenantId: TA, userId: PARENT }, B = { tenantId: TB, userId: PB };

const pdf = (extra = "") => new TextEncoder().encode("%PDF-1.7\n" + "x".repeat(200) + extra);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const input = (over: Record<string, unknown> = {}) => createDocumentSchema.parse({ title: "Birth certificate", category: "identity", subject_kind: "student", subject_id: S1, visibility: "guardian", ...over });

let db: PGlite;
const store = createMemoryDocumentStorage();
let svc: ReturnType<typeof createDocumentsService>;

async function put(actor: { tenantId: string; userId: string }, docId: string, bytes: Uint8Array, over: { mime?: string; claimSha?: string; claimSize?: number } = {}) {
  const begun = await svc.beginUpload(actor, docId, beginUploadSchema.parse({ mime_type: over.mime ?? "application/pdf", size_bytes: over.claimSize ?? bytes.length, sha256: over.claimSha ?? sha(bytes), filename: "scan.pdf" }));
  const rows = await db.query<{ storage_key: string }>(`select storage_key from public.document_versions where id=$1`, [begun.version_id]);
  store.put(rows.rows[0]!.storage_key, bytes);
  return { begun, key: rows.rows[0]!.storage_key };
}
const rejects = async (p: Promise<unknown>) => { try { await p; return "no error"; } catch (e) { return e instanceof ApiError ? `${e.status}:${e.code}` : String((e as Error).message); } };

beforeAll(async () => {
  db = await createDb(); svc = createDocumentsService(pgliteRpc(db), store);
  await db.query(`insert into public.tenants (id,name,slug,board,status) values ($1,'Alpha','alpha','CBSE','active'),($2,'Beta','beta','CBSE','active')`, [TA, TB]);
  for (const u of [P, CLERK, PARENT, PB]) await db.query(`insert into auth.users (id) values ($1) on conflict do nothing`, [u]);
  await db.query(`insert into public.tenant_memberships (tenant_id,user_id,role,status) values ($1,$3,'principal','active'),($1,$4,'admin_staff','active'),($1,$5,'parent','active'),($2,$6,'principal','active')`, [TA, TB, P, CLERK, PARENT, PB]);
  await db.query(`insert into public.students (id,tenant_id,admission_no,full_name,class_label,section,status) values ($1,$2,'A1','Asha Rao','5','A','active')`, [S1, TA]);
  const g = await db.query<{ id: string }>(`insert into public.guardians (tenant_id,user_id,full_name,phone) values ($1,$2,'Parent One','+919000000001') returning id`, [TA, PARENT]);
  await db.query(`insert into public.student_guardians (tenant_id,student_id,guardian_id,relationship,is_primary) values ($1,$2,$3,'mother',true)`, [TA, S1, g.rows[0]!.id]);
}, 180000);

describe("documents service: upload, preview, download", () => {
  it("uploads, verifies by reading the object back, then serves signed preview and download URLs", async () => {
    const { document } = await svc.createDocument(A, input());
    const bytes = pdf();
    const { begun } = await put(A, document.id, bytes);
    expect(begun.upload.url).toMatch(/^memory:\/\//);
    const done = await svc.confirmUpload(A, begun.version_id);
    expect(done.document.version_count).toBe(1);
    const prev = await svc.fileUrl(A, document.id, { purpose: "preview", ttlSeconds: 10 });
    const dl = await svc.fileUrl(A, document.id, { purpose: "download", ttlSeconds: 100000 });
    expect(prev.url).toContain("d=inline"); expect(dl.url).toContain("d=attachment");
    expect(prev.expires_in_seconds).toBe(300); expect(dl.expires_in_seconds).toBe(900);   // clamped to 5..15 minutes
    expect(Object.keys(prev)).not.toContain("storage_key");
  });
  it("rejects an upload whose bytes do not match the declared hash, and deletes the object", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Tampered" }));
    const { begun, key } = await put(A, document.id, pdf("a"), { claimSha: sha(pdf("b")), claimSize: pdf("a").length });
    expect(await rejects(svc.confirmUpload(A, begun.version_id))).toBe("422:upload_rejected");
    expect(store.objects.has(key)).toBe(false);
    expect((await svc.getDocument(A, document.id)).document.version_count).toBe(0);
  });
  it("rejects a file whose contents are not the declared type, even with a matching hash", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Disguised" }));
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const { begun } = await put(A, document.id, html);
    expect(await rejects(svc.confirmUpload(A, begun.version_id))).toBe("422:upload_rejected");
    expect(magicMatches("application/pdf", html)).toBe(false);
    expect(magicMatches("image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe(true);
  });
  it("rejects a confirm when nothing was uploaded", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Empty" }));
    const begun = await svc.beginUpload(A, document.id, beginUploadSchema.parse({ mime_type: "application/pdf", size_bytes: 500, sha256: "a".repeat(64) }));
    expect(await rejects(svc.confirmUpload(A, begun.version_id))).toBe("422:upload_rejected");
  });
  it("keeps the old version downloadable by managers after a replacement, and the family sees only the current one", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Marks" }));
    const v1 = await put(A, document.id, pdf("1")); await svc.confirmUpload(A, v1.begun.version_id);
    const v2 = await put(A, document.id, pdf("2")); await svc.confirmUpload(A, v2.begun.version_id);
    expect((await svc.fileUrl(A, document.id, { purpose: "download", version: 1 })).version_no).toBe(1);
    expect(await rejects(svc.fileUrl(PA, document.id, { purpose: "download", version: 1 }))).toBe("404:not_found");
    expect((await svc.fileUrl(PA, document.id, { purpose: "download" })).version_no).toBe(2);
    const detail = await svc.getDocument(A, document.id);
    expect(detail.versions.map((v) => v.version_no)).toEqual([2, 1]);
    expect(JSON.stringify(detail)).not.toContain("storage_key");
  });
  it("answers 404 for a stranger, another school and a missing document alike", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Private", visibility: "private", subject_kind: "school", subject_id: null, category: "general" }));
    expect(await rejects(svc.getDocument(PA, document.id))).toBe("404:not_found");
    expect(await rejects(svc.getDocument(B, document.id))).toBe("404:not_found");
    expect(await rejects(svc.fileUrl(B, document.id, { purpose: "download" }))).toBe("404:not_found");
    expect(await rejects(svc.getDocument(A, "99999999-9999-4999-8999-999999999999"))).toBe("404:not_found");
  });
  it("closes abandoned uploads and removes their objects", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Abandoned" }));
    const { key } = await put(A, document.id, pdf("z"));
    await db.query(`update public.document_versions set created_at = now() - interval '3 hours' where storage_key=$1`, [key]);
    const r = await svc.sweepPending();
    expect(r.closed).toBeGreaterThanOrEqual(1); expect(store.objects.has(key)).toBe(false);
  });
});

describe("documents service: M18 attachments and M17 references", () => {
  it("issues an opaque token, never exposing a key or URL, and opens it only for the bound recipient", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Report card" }));
    const up = await put(A, document.id, pdf("rc")); await svc.confirmUpload(A, up.begun.version_id);
    const att = await svc.issueAttachment(A, document.id, { recipient_user_id: PARENT, ttl_hours: 24, max_uses: 2, grant_access: false, source: "comms:1" });
    expect(att.token).toMatch(/^[A-Za-z0-9_-]{40,}$/); expect(att.attachment_ref).toBe(`m25:att:${att.token}`);
    expect(JSON.stringify(att)).not.toMatch(/storage|tenants\//);
    const stored = await db.query<{ token_digest: string }>(`select token_digest from public.document_attachment_grants where document_id=$1`, [document.id]);
    expect(stored.rows[0]!.token_digest).toBe(hashToken(att.token)); expect(stored.rows[0]!.token_digest).not.toContain(att.token);
    expect(await svc.openAttachment(CL, att.token)).toMatchObject({ ok: false, reason: "not_found" });
    const ok = await svc.openAttachment(PA, att.attachment_ref);
    expect(ok).toMatchObject({ ok: true, uses_left: 1 }); expect((ok as { url: string }).url).toContain("d=attachment");
    expect(await svc.openAttachment(PA, "garbage")).toMatchObject({ ok: false, reason: "not_found" });
    expect(await svc.openAttachment({ tenantId: TB, userId: PB }, att.token)).toMatchObject({ ok: false, reason: "not_found" });
  });
  it("refuses to attach to someone who cannot read the document", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Office only", visibility: "office", subject_kind: "school", subject_id: null, category: "general" }));
    const up = await put(A, document.id, pdf("oo")); await svc.confirmUpload(A, up.begun.version_id);
    expect(await rejects(svc.issueAttachment(A, document.id, { recipient_user_id: PARENT, ttl_hours: 24, max_uses: 2, grant_access: false }))).toBe("422:recipient_not_authorized");
  });
  it("resolves m25:doc references and reports everything else as unsupported", async () => {
    const { document } = await svc.createDocument(A, input({ title: "Invoice scan", category: "procurement", subject_kind: "school", subject_id: null, visibility: "office", entity_type: "invoice", entity_id: "40000000-0000-4000-8000-000000000001" }));
    const up = await put(A, document.id, pdf("inv")); await svc.confirmUpload(A, up.begun.version_id);
    expect(await svc.resolveRef(CL, document.ref)).toMatchObject({ resolved: true, can_download: true });
    expect(await svc.resolveRef(PA, document.ref)).toMatchObject({ resolved: false, reason: "unavailable" });
    expect(await svc.resolveRef(A, "https://x/y")).toMatchObject({ resolved: false, reason: "unsupported_reference" });
  });
});

describe("documents service: input contracts", () => {
  it("validates create and upload input", () => {
    expect(() => createDocumentSchema.parse({ title: "x", category: "certificate" })).toThrow();
    expect(() => createDocumentSchema.parse({ title: "x", category: "identity", subject_kind: "student" })).toThrow(/student or staff/);
    expect(() => createDocumentSchema.parse({ title: "x", category: "general", visibility: "guardian" })).toThrow();
    expect(() => createDocumentSchema.parse({ title: "x", category: "general", entity_type: "invoice" })).toThrow();
    expect(() => beginUploadSchema.parse({ mime_type: "text/html", size_bytes: 10, sha256: "a".repeat(64) })).toThrow();
    expect(() => beginUploadSchema.parse({ mime_type: "application/pdf", size_bytes: 16 * 1024 * 1024, sha256: "a".repeat(64) })).toThrow();
    expect(() => beginUploadSchema.parse({ mime_type: "application/pdf", size_bytes: 10, sha256: "xyz" })).toThrow();
  });
});

describe("bulk certificate helpers", () => {
  const stub = (fail: Set<string>) => ({
    async createRequest(_a: unknown, i: { student_id: string; idempotency_key: string }) { if (fail.has(i.student_id)) throw new ApiError(422, "student_not_eligible"); return { request: { id: "r-" + i.student_id, status: "submitted" }, replayed: i.idempotency_key.endsWith("dup") }; },
    async issueFromRequest(_a: unknown, id: string) { if (fail.has(id)) throw new ApiError(409, "invalid_transition"); return { certificate: { id: "c-" + id, serial_no: "BON/1" }, replayed: false }; },
  }) as unknown as ReturnType<typeof createCertificateLifecycleService>;
  const actor = { tenantId: TA, userId: P, role: "principal" };
  it("reports per-student results and never lets one failure stop the rest", async () => {
    const r = await bulkCreateRequests(stub(new Set(["s2"])), actor, { type_code: "bonafide", academic_year_label: "2026-27", campus_code: "", student_ids: ["s1", "s2", "s3"], idempotency_prefix: "bulk-1" });
    expect(r.items.map((i) => `${i.id}:${i.ok}`)).toEqual(["s1:true", "s2:false", "s3:true"]); expect(r.created).toBe(2); expect(r.failed).toBe(1);
    expect(r.items[1]!.reason).toBe("student_not_eligible");
  });
  it("issues in order, registers each certificate, and reports failures without registering them", async () => {
    const seen: string[] = [];
    const r = await bulkIssue(stub(new Set(["r2"])), actor, { request_ids: ["r1", "r2", "r3"], require_signature: false }, async (id) => { seen.push(id); });
    expect(r.issued).toBe(2); expect(r.failed).toBe(1); expect(seen).toEqual(["c-r1", "c-r3"]);
  });
});
