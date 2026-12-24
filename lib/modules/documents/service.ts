import { createHash, randomBytes } from "node:crypto";
import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { clampReadTtl, magicMatches, type DocumentStorage } from "./storage";
import { DOC_MAX_BYTES, DOC_REF_RE, type BeginUploadInput, type CreateDocumentInput } from "./schemas";

export interface Actor { tenantId: string; userId: string }
export interface Audit { ipHash?: string | null; userAgent?: string | null }

type DocumentView = {
  id: string; title: string; category: string; subject_kind: string; subject_id: string | null; entity_type: string | null; entity_id: string | null; visibility: string; status: string;
  tags: string[]; metadata: Record<string, unknown>; expires_on: string | null; campus_code: string; certificate_id: string | null; version_count: number; created_by: string; created_at: string; updated_at: string;
  current: { version_no: number; mime_type: string; size_bytes: number; original_filename: string | null; confirmed_at: string } | null; ref: string;
};
export type DocumentDetail = {
  found: true; document: DocumentView; access: { via: string; can_download: boolean; can_manage: boolean; can_share: boolean; certificate_revoked: boolean };
  versions: { version_no: number; status: string; mime_type: string; size_bytes: number; original_filename: string | null; sha256: string; uploaded_by: string; created_at: string; confirmed_at: string | null }[];
  shares: { id: string; grantee_user_id: string; can_download: boolean; expires_at: string; created_at: string; note: string | null }[];
};

const notFound = () => new ApiError(404, "not_found");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/**
 * The document vault. All decisions are made by the database functions (who may see, change, share or download); this layer adds the parts a
 * database cannot do: talking to object storage, checking file contents, and turning an authorisation into a short-lived signed URL.
 * Storage keys are read here and used here; they are never returned to a caller.
 */
export function createDocumentsService(db: Rpc, storage: DocumentStorage) {
  const a = (x: Actor) => ({ p_tenant_id: x.tenantId, p_actor_id: x.userId });

  async function createDocument(x: Actor, input: CreateDocumentInput) {
    return call<{ document: DocumentView; replayed: boolean }>(db, "docs_create_v1", {
      ...a(x), p_title: input.title, p_category: input.category, p_subject_kind: input.subject_kind, p_subject_id: input.subject_id ?? null, p_visibility: input.visibility, p_campus_code: input.campus_code,
      p_tags: input.tags, p_metadata: input.metadata, p_expires_on: input.expires_on ?? null, p_entity_type: input.entity_type ?? null, p_entity_id: input.entity_id ?? null, p_idempotency_key: input.idempotency_key ?? null,
    });
  }

  /** Step 1 of an upload: the server records the expected size and SHA-256, picks the key, and hands back a one-time signed upload URL. */
  async function beginUpload(x: Actor, documentId: string, input: BeginUploadInput) {
    const key = storage.newKey(x.tenantId, input.mime_type);
    const begun = await call<{ version_id: string; version_no: number; document_id: string }>(db, "docs_version_begin_v1", {
      ...a(x), p_document_id: documentId, p_mime: input.mime_type, p_size: input.size_bytes, p_sha256: input.sha256.toLowerCase(), p_filename: input.filename ?? null,
      p_provider: storage.providerName, p_storage_key: key, p_new_expires_on: input.new_expires_on ?? null,
    });
    const up = await storage.presignUpload({ tenantId: x.tenantId, key, mime: input.mime_type, size: input.size_bytes });
    return { version_id: begun.version_id, version_no: begun.version_no, upload: { url: up.url, method: up.method, headers: up.headers, expires_in_seconds: up.expiresInSeconds } };
  }

  /**
   * Step 2: read the stored object back, check its size, SHA-256 and first bytes against what was declared, and only then let the database
   * make it the live version. A mismatch closes the upload, deletes the object and reports why; the previous version stays live.
   */
  async function confirmUpload(x: Actor, versionId: string) {
    const pending = await call<{ storage_key: string; mime_type: string; size_bytes: number } | null>(db, "docs_version_peek_v1", { ...a(x), p_version_id: versionId });
    if (!pending) throw notFound();
    const seen = await storage.inspect(x.tenantId, pending.storage_key, DOC_MAX_BYTES);
    const found = seen.exists ? { size: seen.size, sha: seen.sha256, mime: magicMatches(pending.mime_type, seen.head) ? pending.mime_type : "unrecognised" } : { size: 0, sha: "", mime: "missing" };
    const r = await call<{ ok: boolean; reason?: string; replayed?: boolean; storage_key?: string; document?: DocumentView }>(db, "docs_version_confirm_v1", {
      ...a(x), p_version_id: versionId, p_found_size: found.size, p_found_sha256: found.sha, p_found_mime: found.mime,
    });
    if (!r.ok) {
      if (seen.exists && r.storage_key) await storage.remove(x.tenantId, r.storage_key).catch(() => undefined);
      if (r.reason === "document_not_active") throw new ApiError(409, "conflict", "The document was archived or deleted while the file was uploading, so the upload was discarded.");
      throw new ApiError(422, "upload_rejected", seen.exists ? "The uploaded file does not match what was declared (size, SHA-256 or file type)." : "The file was not uploaded.");
    }
    return { document: r.document!, replayed: Boolean(r.replayed) };
  }

  async function getDocument(x: Actor, id: string, audit: Audit = {}) {
    const r = await call<DocumentDetail | { found: false }>(db, "docs_get_v1", { ...a(x), p_document_id: id, p_ip_hash: audit.ipHash ?? null, p_ua: audit.userAgent ?? null });
    if (!r.found) throw notFound();
    return r;
  }

  async function listDocuments(x: Actor, filters: Record<string, unknown>) {
    return call<{ items: DocumentView[]; total: number; limit: number; offset: number }>(db, "docs_list_v1", { ...a(x), p_filters: filters });
  }

  /** Authorises a read and returns a short-lived signed URL. `preview` opens inline, `download` saves. The URL is the only thing that leaves. */
  async function fileUrl(x: Actor, id: string, opts: { purpose: "preview" | "download"; version?: number | null; ttlSeconds?: number } & Audit) {
    const r = await call<{ found: boolean; storage_key: string; mime_type: string; filename: string; version_no: number; certificate_revoked: boolean; restricted?: boolean }>(db, "docs_file_authorize_v1", {
      ...a(x), p_document_id: id, p_version_no: opts.version ?? null, p_purpose: opts.purpose, p_ip_hash: opts.ipHash ?? null, p_ua: opts.userAgent ?? null,
    });
    if (!r.found) throw notFound();
    const signed = await storage.presignRead({ tenantId: x.tenantId, key: r.storage_key, ttlSeconds: clampReadTtl(opts.ttlSeconds), restricted: r.restricted === true, filename: r.filename, disposition: opts.purpose === "preview" ? "inline" : "attachment", mime: r.mime_type });
    return { url: signed.url, expires_in_seconds: signed.expiresInSeconds, mime_type: r.mime_type, filename: r.filename, version_no: r.version_no, certificate_revoked: r.certificate_revoked };
  }

  const update = (x: Actor, id: string, patch: Record<string, unknown>) => call<{ document: DocumentView }>(db, "docs_update_v1", { ...a(x), p_document_id: id, p_patch: patch });
  const setStatus = (x: Actor, id: string, to: string, reason?: string) => call<{ document: DocumentView; replayed: boolean }>(db, "docs_set_status_v1", { ...a(x), p_document_id: id, p_to: to, p_reason: reason ?? null });
  const share = (x: Actor, id: string, i: { grantee_user_id: string; can_download: boolean; ttl_days: number; note?: string | null }) =>
    call<{ id: string; expires_at: string; can_download: boolean }>(db, "docs_share_v1", { ...a(x), p_document_id: id, p_grantee_user_id: i.grantee_user_id, p_can_download: i.can_download, p_ttl_days: i.ttl_days, p_note: i.note ?? null });
  const revokeShare = (x: Actor, shareId: string) => call<{ id: string; replayed: boolean }>(db, "docs_share_revoke_v1", { ...a(x), p_share_id: shareId });

  /**
   * M18 contract, sender side: returns an opaque token (shown once) for a message to carry. The token is bound to one recipient, expires, has a use limit
   * and is stored only as a SHA-256 digest. The message must never contain a file URL or storage key.
   */
  async function issueAttachment(x: Actor, id: string, i: { recipient_user_id: string; ttl_hours: number; max_uses: number; grant_access: boolean; source?: string | null }) {
    const token = randomBytes(32).toString("base64url");
    const r = await call<{ ok: boolean; reason?: string; id?: string; expires_at?: string; max_uses?: number; title?: string }>(db, "docs_attachment_issue_v1", {
      ...a(x), p_document_id: id, p_recipient_user_id: i.recipient_user_id, p_token_digest: hashToken(token), p_ttl_hours: i.ttl_hours, p_max_uses: i.max_uses, p_grant_access: i.grant_access, p_source: i.source ?? null,
    });
    if (!r.ok) throw new ApiError(422, r.reason ?? "recipient_not_authorized", "The recipient is not allowed to read this document. Share it with them first, or send with access granted.");
    return { token, attachment_ref: `m25:att:${token}`, expires_at: r.expires_at!, max_uses: r.max_uses!, title: r.title! };
  }
  const revokeAttachments = (x: Actor, id: string) => call<{ revoked: number }>(db, "docs_attachment_revoke_v1", { ...a(x), p_document_id: id });

  /** M18 contract, recipient side. Re-checks the recipient's access now; returns a signed URL, or why it cannot be opened. */
  async function openAttachment(x: Actor, tokenOrRef: string, audit: Audit = {}) {
    const token = tokenOrRef.startsWith("m25:att:") ? tokenOrRef.slice(8) : tokenOrRef;
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return { ok: false as const, reason: "not_found" };
    const r = await call<{ ok: boolean; reason?: string; tenant_id?: string; storage_key?: string; mime_type?: string; filename?: string; title?: string; uses_left?: number; restricted?: boolean }>(db, "docs_attachment_open_v1", {
      p_actor_id: x.userId, p_token_digest: hashToken(token), p_ip_hash: audit.ipHash ?? null, p_ua: audit.userAgent ?? null,
    });
    if (!r.ok) return { ok: false as const, reason: r.reason ?? "not_found" };
    if (r.tenant_id !== x.tenantId) return { ok: false as const, reason: "not_found" };   // a token from another school never opens here
    const signed = await storage.presignRead({ tenantId: x.tenantId, key: r.storage_key!, restricted: r.restricted === true, filename: r.filename, disposition: "attachment", mime: r.mime_type! });
    return { ok: true as const, url: signed.url, expires_in_seconds: signed.expiresInSeconds, title: r.title!, mime_type: r.mime_type!, uses_left: r.uses_left! };
  }

  /** M17 contract: resolves a stored `m25:doc:<id>` reference. Anything else (legacy strings, other modules' refs) is reported as unsupported, not an error. */
  async function resolveRef(x: Actor, ref: string, audit: Audit = {}) {
    if (!DOC_REF_RE.test(ref)) return { resolved: false as const, reason: "unsupported_reference" as const };
    return call<{ resolved: boolean; reason?: string; document?: DocumentView; can_download?: boolean; certificate_revoked?: boolean }>(db, "docs_ref_resolve_v1", { ...a(x), p_ref: ref, p_ip_hash: audit.ipHash ?? null });
  }

  const registerCertificate = (x: Actor, certificateId: string) => call<{ registered: number }>(db, "docs_register_certificate_v1", { ...a(x), p_certificate_id: certificateId });
  const report = (x: Actor) => call<Record<string, unknown>>(db, "docs_report_v1", a(x));
  const missing = (x: Actor, subjectKind: "student" | "staff", category: string, limit = 100) => call<{ total: number; items: { id: string; name: string; admission_no: string | null; class_label: string | null }[] }>(db, "docs_missing_v1", { ...a(x), p_subject_kind: subjectKind, p_category: category, p_limit: limit });
  const setRequirement = (x: Actor, i: { subject_kind: string; category: string; label: string; required: boolean }) => call(db, "docs_requirements_set_v1", { ...a(x), p_subject_kind: i.subject_kind, p_category: i.category, p_label: i.label, p_required: i.required });
  const audit = (x: Actor, filters: Record<string, unknown>) => call<Record<string, unknown>[]>(db, "docs_audit_list_v1", { ...a(x), p_filters: filters });

  /** Cron: closes uploads nobody finished and deletes their objects. Returns how many objects were removed. */
  async function sweepPending() {
    const keys = await call<{ tenant_id: string; storage_key: string }[]>(db, "docs_pending_sweep_v1", {});
    let removed = 0;
    for (const k of keys) { try { await storage.remove(k.tenant_id, k.storage_key); removed++; } catch { /* the object may never have been written */ } }
    return { closed: keys.length, removed };
  }
  const scanExpiry = () => call<number>(db, "docs_expiry_scan_v1", {});

  return { createDocument, beginUpload, confirmUpload, getDocument, listDocuments, fileUrl, update, setStatus, share, revokeShare, issueAttachment, revokeAttachments, openAttachment, resolveRef, registerCertificate, report, missing, setRequirement, audit, sweepPending, scanExpiry };
}
export type DocumentsService = ReturnType<typeof createDocumentsService>;
