import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ResolvedDomain } from "@/lib/modules/site-domains/canonical";

/** Active custom domain of a school (migration 070). Suspended, unverified, expired, removed or invalid names return nothing. */
export async function lookupActiveDomain(host: string): Promise<ResolvedDomain | null> {
  const { data, error } = await createAdminClient().rpc("site_domain_resolve", { p_host: host });
  if (error) throw new Error("domain lookup failed");
  const r = (Array.isArray(data) ? data[0] : data) as ResolvedDomain | undefined;
  return r ?? null;
}
