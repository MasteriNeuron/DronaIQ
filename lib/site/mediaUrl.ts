/** URL for an object under the tenant's own public/ prefix; null when unconfigured or out-of-scope. */
export function publicMediaUrl(tenantId: string, key: string | undefined | null, base = process.env.S3_PUBLIC_BASE_URL): string | null {
  if (!key || !base) return null;
  if (!key.startsWith(`tenants/${tenantId}/public/`) || key.includes("..")) return null;
  return `${base.replace(/\/$/, "")}/${key}`;
}
