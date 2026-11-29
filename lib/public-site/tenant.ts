import "server-only";
import { tenantResolver } from "@/lib/tenant";
import { supabaseTenantStore } from "@/lib/tenant/store";
import type { TenantRecord } from "@/lib/tenant/types";
import { canServePublicSite, PUBLIC_SLUG } from "./data";

/** The school a public request may see, or null (which callers turn into a 404). The host decides first; the slug only has to agree. */
export async function findServablePublicTenant(slug: string, host: string | null): Promise<TenantRecord | null> {
  if (!PUBLIC_SLUG.test(slug)) return null;
  const tenant = await supabaseTenantStore.findTenantBySlug(slug);
  if (!tenant) return null;
  const hostCtx = await tenantResolver.resolve(host).catch(() => null);
  return canServePublicSite(tenant, hostCtx?.tenant.id ?? null) ? tenant : null;
}
