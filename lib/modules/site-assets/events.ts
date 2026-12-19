import { call, type Rpc } from "@/lib/db/rpc";
import type { EventHandler } from "@/core/events/processor";
import type { PublicCache } from "@/lib/modules/site-publishing/events";
import type { StoragePort } from "./ports";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const slugs = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20) : []);

export interface AssetEventDeps {
  db: Rpc;
  /** Storage is built lazily: if it is not configured, the event fails visibly (retry, then dead letter) instead of being lost. */
  storage: () => StoragePort;
  cache: PublicCache;
  tenantSlug: (tenantId: string) => Promise<string | null>;
  /** Purge the CDN copy of an asset URL (Cloudflare when configured). Must throw on failure so the event is retried. */
  purgeAsset?: (publicKey: string) => Promise<void>;
}

/**
 * Consumers for asset events. Each is safe to repeat: copying overwrites the same file, deleting a missing file is fine, and marking
 * ready only changes a row that is still waiting. A failure here never changes the database decision; it is retried and then dead-lettered.
 */
export function buildAssetEventHandlers(d: AssetEventDeps): Record<string, EventHandler> {
  const refreshPages = async (tenantId: string, pages: string[]) => {
    const slug = await d.tenantSlug(tenantId);
    if (!slug) return;
    for (const p of pages) await d.cache.invalidate({ tenantId, slug, pageSlug: p });
  };
  return {
    "website.asset.publish_requested": async (ev) => {
      const assetId = str(ev.payload.asset_id), priv = str(ev.payload.storage_key), pub = str(ev.payload.public_key);
      const mime = str(ev.payload.mime_type);
      if (!assetId || !priv || !pub || !mime) throw new Error("asset event is incomplete");
      await d.storage().copyToPublic({ tenantId: ev.tenant_id, privateKey: priv, publicKey: pub, mime });
      await call(d.db, "site_asset_mark_public_ready", { p_tenant: ev.tenant_id, p_asset: assetId });
    },
    "website.asset.withdrawn": async (ev) => {
      const pub = str(ev.payload.public_key);
      if (pub) { await d.storage().remove({ tenantId: ev.tenant_id, key: pub }); await d.purgeAsset?.(pub); }
      // notices (and their attachment links) are on the home page, so it is always refreshed in addition to the pages that used the asset
      await refreshPages(ev.tenant_id, ["", ...slugs(ev.payload.slugs).filter((x) => x !== "")]);
    },
    /** A gallery row went down because its asset stopped being publishable: refresh the pages that list the gallery. */
    "website.gallery.changed": async (ev) => { await refreshPages(ev.tenant_id, ["", "gallery"]); },
    /** A principal asked for legacy public photos to be taken out of public storage (never automatic). */
    "website.media.legacy_secure_requested": async (ev) => {
      const keys = Array.isArray(ev.payload.public_keys) ? ev.payload.public_keys.filter((k): k is string => typeof k === "string") : [];
      for (const k of keys) {
        await d.storage().moveToPrivate({ tenantId: ev.tenant_id, publicKey: k });
        await d.purgeAsset?.(k);
      }
      await refreshPages(ev.tenant_id, ["", "gallery"]);
    },
    /**
     * One school's legacy cutover: move every planned object out of public storage, then check that none is still reachable. Anything that is
     * still reachable is reported to the database (the run stays "executing") and the event fails, so it is retried and then dead-lettered.
     */
    "website.legacy.cutover_requested": async (ev) => {
      const run = str(ev.payload.run_id);
      const keys = Array.isArray(ev.payload.public_keys) ? ev.payload.public_keys.filter((k): k is string => typeof k === "string") : [];
      if (!run) throw new Error("cutover event is incomplete");
      const failed: string[] = [];
      for (const k of keys) {
        try {
          await d.storage().moveToPrivate({ tenantId: ev.tenant_id, publicKey: k });
          await d.purgeAsset?.(k);
          if (await d.storage().publicObjectExists({ tenantId: ev.tenant_id, publicKey: k })) failed.push(k);
        } catch { failed.push(k); }
      }
      await call(d.db, "site_legacy_cutover_complete", { p_tenant: ev.tenant_id, p_run: run, p_failed: failed });
      await refreshPages(ev.tenant_id, ["", "gallery"]);
      if (failed.length > 0) throw new Error(`${failed.length} object(s) are still public`);
    },
    /** Rollback: restore the bytes only. The database keeps everything unserved and unverified. */
    "website.legacy.rollback_requested": async (ev) => {
      const keys = Array.isArray(ev.payload.public_keys) ? ev.payload.public_keys.filter((k): k is string => typeof k === "string") : [];
      for (const k of keys) { await d.storage().restoreToPublic({ tenantId: ev.tenant_id, publicKey: k }); await d.purgeAsset?.(k); }
    },
    "website.asset.purge_requested": async (ev) => {
      for (const k of [str(ev.payload.storage_key), str(ev.payload.public_key)]) if (k) await d.storage().remove({ tenantId: ev.tenant_id, key: k });
      if (str(ev.payload.public_key)) await d.purgeAsset?.(str(ev.payload.public_key));
    },
  };
}
