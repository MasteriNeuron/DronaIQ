import "server-only";
import { z } from "zod";
import { createRuntimeAssetService } from "./runtime";

/**
 * The old upload routes used to hand out links into the PUBLIC folder. They now register a private asset in the governed lifecycle and
 * return the same shape ({ key, url, method, headers }) plus the asset id. `key` is the PRIVATE object key. Nothing is public until a
 * principal approves the asset (/api/v1/site/assets) and the server has copied it.
 *
 * Client input is never trusted for where the file goes: visibility, storage path and public URL fields are ignored (or refused).
 */
export const PUBLIC_UPLOAD_REFUSED = {
  error: "public_upload_not_allowed",
  message: "Files cannot be uploaded straight to public storage. Upload privately, then ask the principal to approve the file for the website (/api/v1/site/assets).",
} as const;

export const LegacyImageBody = z.object({
  contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
  size: z.number().int().positive(),
  filename: z.string().max(200).optional(),
});

export async function registerPrivateUpload(
  actor: { tenantId: string; userId: string },
  i: { category: "gallery" | "disclosure_document"; contentType: string; size: number; filename?: string },
) {
  const ext = i.contentType === "application/pdf" ? "pdf" : i.contentType.split("/")[1]!.replace("jpeg", "jpg");
  const out = await createRuntimeAssetService().beginUpload(actor, { category: i.category, filename: i.filename ?? `upload.${ext}`, mime: i.contentType, size: i.size });
  return { key: out.key, url: out.upload.url, method: out.upload.method, headers: out.upload.headers, asset_id: out.asset_id, visibility: "private" as const };
}

/**
 * Finds the registered asset a legacy form field points at. The client sends a storage key (the private key the upload route returned, or the
 * reviewed public key of an approved asset); the school comes from the session. A key that is not a registered asset of this school is refused,
 * so a hand-written key or someone else's file can never reach the gallery or the logo.
 */
export async function resolveAssetByKey(tenantId: string, key: string): Promise<{ id: string; processing_status: string; visibility: string } | null> {
  if (!key || key.length > 300 || /(^|\/)\.\.(\/|$)|\/\//.test(key) || !key.startsWith(`tenants/${tenantId}/`)) return null;
  const { createAdminClient } = await import("@/lib/supabase/admin");
  const db = createAdminClient();
  const col = key.startsWith(`tenants/${tenantId}/public/`) ? "public_key" : "storage_key";
  const { data } = await db.from("site_assets").select("id, processing_status, visibility").eq("tenant_id", tenantId).eq(col, key).is("deleted_at", null).maybeSingle();
  return data ?? null;
}
