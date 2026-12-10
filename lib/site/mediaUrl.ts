/** URL for an object under the tenant's own public/ prefix; null when unconfigured or out-of-scope. */
export function publicMediaUrl(tenantId: string, key: string | undefined | null, base = process.env.S3_PUBLIC_BASE_URL): string | null {
  if (!key || !base) return null;
  if (!key.startsWith(`tenants/${tenantId}/public/`) || key.includes("..")) return null;
  return `${base.replace(/\/$/, "")}/${key}`;
}

/** DronaIQ's own sample school photos, served from /photos/school/. Used by demo sites and as safe defaults. */
const SAMPLE_PHOTO = /^\/photos\/school\/[a-z0-9-]{2,60}\.webp$/;

/** URL for a site image: the tenant's own public media, or one of DronaIQ's sample photos. */
export function siteImageUrl(tenantId: string, key: string | undefined | null, base = process.env.S3_PUBLIC_BASE_URL): string | null {
  if (key && SAMPLE_PHOTO.test(key)) return key;
  return publicMediaUrl(tenantId, key, base);
}
