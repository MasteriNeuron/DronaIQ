import { createHash } from "node:crypto";
import { call, type Rpc } from "@/lib/db/rpc";
import { ApiError } from "@/lib/api/errors";
import { AssetPolicyError, ASSET_TYPES, checkDimensions, imageSize, sniffMime, validateUploadRequest } from "./policy";
import type { ConsentPort, ScannerPort, StoragePort } from "./ports";

export interface Actor { tenantId: string; userId: string }
interface AssetRow { id: string; category: string; storage_key: string; mime_type: keyof typeof ASSET_TYPES; declared_size: number; contains_students: boolean; processing_status: string }

/** Keeps the file side (storage, scan, consent source) and the database side (the rules) in step. The database is the authority on state. */
export function createSiteAssetService(deps: { db: Rpc; storage: StoragePort; scanner: ScannerPort; consent: ConsentPort }) {
  const { db, storage } = deps;
  const a = (c: Actor) => ({ p_actor: c.userId, p_tenant: c.tenantId });
  const badRequest = (e: unknown) => { if (e instanceof AssetPolicyError) throw new ApiError(400, "invalid_asset", e.message); throw e; };

  /** Immediately before a step that depends on it, ask the consent owner again: yesterday's answer is not enough. */
  async function syncConsentIfStudents(c: Actor, id: string) {
    const row = await call<AssetRow>(db, "site_asset_get", { ...a(c), p_asset: id });
    if (!row.contains_students) return;
    const r = await deps.consent.check({ tenantId: c.tenantId, assetId: id, purpose: "website_publication" }).catch(() => ({ state: "source_unavailable" as const, ref: undefined }));
    await call(db, "site_asset_set_consent", { p_tenant: c.tenantId, p_asset: id, p_state: r.state, p_consent_ref: r.ref ?? null });
  }

  return {
    /** Step 1: validate the request, register the asset (always private) and hand back a short-lived upload link. Nothing is public. */
    async beginUpload(c: Actor, i: { category: string; filename: string; mime: string; size: number; contains_students?: boolean; alt_text?: string }) {
      let v; try { v = validateUploadRequest({ category: i.category, mime: i.mime, size: i.size, filename: i.filename }); } catch (e) { return badRequest(e); }
      const signed = await storage.presignPrivateUpload({ tenantId: c.tenantId, mime: v.mime, size: i.size });
      const id = await call<string>(db, "site_asset_register", { ...a(c), p_category: i.category, p_original_filename: i.filename.slice(0, 200), p_mime: v.mime, p_size: i.size, p_storage_key: signed.key, p_contains_students: i.contains_students ?? false, p_alt_text: i.alt_text ?? null });
      return { asset_id: id, key: signed.key, upload: { url: signed.url, method: signed.method, headers: signed.headers } };
    },

    /** Step 2: after the browser has uploaded, the server reads the stored object itself and checks size, real type, dimensions and hash. */
    async completeUpload(c: Actor, assetId: string) {
      const row = await call<AssetRow>(db, "site_asset_get", { ...a(c), p_asset: assetId });
      if (row.processing_status !== "uploading" && row.processing_status !== "failed") return { status: row.processing_status };   // repeat call: nothing to do
      const rule = ASSET_TYPES[row.mime_type];
      const fail = (msg: string) => call<{ status: string }>(db, "site_asset_complete", { ...a(c), p_asset: assetId, p_ok: false, p_size: row.declared_size, p_sha256: null, p_width: null, p_height: null, p_error: msg });
      let head; try { head = await storage.head({ tenantId: c.tenantId, key: row.storage_key }); } catch { return fail("the uploaded file was not found"); }
      if (head.size !== row.declared_size) return fail("the uploaded file size differs from what was declared");
      const hashable = row.mime_type !== "video/mp4";
      const bytes = await storage.read({ tenantId: c.tenantId, key: row.storage_key, maxBytes: hashable ? rule.maxBytes : 65536 });
      if (sniffMime(bytes) !== row.mime_type) return fail("the file content does not match its declared type");
      let dims: { width: number; height: number } | null = null;
      try { dims = rule.image ? imageSize(bytes, row.mime_type) : null; checkDimensions(dims, rule.image); } catch (e) { return fail(e instanceof AssetPolicyError ? e.message : "image could not be read"); }
      const sha = hashable ? createHash("sha256").update(bytes).digest("hex") : null;
      const out = await call<{ status: string; duplicate_of?: string | null }>(db, "site_asset_complete", { ...a(c), p_asset: assetId, p_ok: true, p_size: head.size, p_sha256: sha, p_width: dims?.width ?? null, p_height: dims?.height ?? null, p_error: null });
      if (out.status === "verified") {
        const verdict = await deps.scanner.scan({ tenantId: c.tenantId, key: row.storage_key, bytes }).catch(() => "error" as const);
        if (verdict !== "pending") await call(db, "site_asset_set_scan", { p_tenant: c.tenantId, p_asset: assetId, p_status: verdict });
        if (row.contains_students) await this.refreshConsent(c, assetId);
      }
      return out;
    },

    /** Asks the consent owner (Module 4) and records its answer; any failure to ask is recorded as "source_unavailable" and blocks publication. */
    async refreshConsent(c: Actor, assetId: string) {
      const r = await deps.consent.check({ tenantId: c.tenantId, assetId, purpose: "website_publication" }).catch(() => ({ state: "source_unavailable" as const, ref: undefined }));
      await call(db, "site_asset_set_consent", { p_tenant: c.tenantId, p_asset: assetId, p_state: r.state, p_consent_ref: r.ref ?? null });
      return r.state;
    },

    updateMeta: (c: Actor, id: string, alt: string | null, caption: string | null) => call<void>(db, "site_asset_update_meta", { ...a(c), p_asset: id, p_alt: alt, p_caption: caption }),
    submit: async (c: Actor, id: string) => { await syncConsentIfStudents(c, id); return call<void>(db, "site_asset_submit", { ...a(c), p_asset: id }); },
    approve: async (c: Actor, id: string, note?: string) => { await syncConsentIfStudents(c, id); return call<void>(db, "site_asset_approve", { ...a(c), p_asset: id, p_note: note ?? null }); },
    reject: (c: Actor, id: string, note: string) => call<void>(db, "site_asset_reject", { ...a(c), p_asset: id, p_note: note }),
    withdraw: (c: Actor, id: string, reason: string) => call<void>(db, "site_asset_withdraw", { ...a(c), p_asset: id, p_reason: reason }),
    archive: (c: Actor, id: string, reason?: string) => call<void>(db, "site_asset_archive", { ...a(c), p_asset: id, p_reason: reason ?? null }),
    replace: (c: Actor, oldId: string, newId: string) => call<unknown>(db, "site_asset_replace", { ...a(c), p_old: oldId, p_new: newId }),
    usage: (c: Actor, id: string) => call<unknown>(db, "site_asset_usage", { ...a(c), p_asset: id }),
    deletePreview: (c: Actor, id: string) => call<unknown>(db, "site_asset_delete_preview", { ...a(c), p_asset: id }),
    remove: (c: Actor, id: string) => call<void>(db, "site_asset_delete", { ...a(c), p_asset: id }),
    list: (c: Actor, visibility: string | null, limit: number, offset: number) => call<unknown[]>(db, "site_asset_list", { ...a(c), p_visibility: visibility, p_limit: limit, p_offset: offset }),
    get: (c: Actor, id: string) => call<unknown>(db, "site_asset_get", { ...a(c), p_asset: id }),
    orphans: (c: Actor, days = 7, limit = 100) => call<unknown[]>(db, "site_asset_orphans", { ...a(c), p_days: days, p_limit: limit }),
    integrity: (c: Actor) => call<unknown>(db, "site_asset_integrity", a(c)),
    /** A short-lived link for staff to look at a PRIVATE original. Never cached, never longer than 5 minutes. */
    async readLink(c: Actor, id: string) { const row = await call<AssetRow>(db, "site_asset_get", { ...a(c), p_asset: id }); return { url: await storage.presignRead({ tenantId: c.tenantId, key: row.storage_key, seconds: 300 }), expires_in: 300 }; },
    /** Module 4 tells us consent was withdrawn: every public asset resting on it comes down and its public copy is deleted by the event consumer. */
    consentWithdrawn: (tenantId: string, consentRef: string, reason?: string) => call<number>(db, "site_asset_consent_withdrawn", { p_tenant: tenantId, p_consent_ref: consentRef, p_reason: reason ?? "consent withdrawn" }),
  };
}
