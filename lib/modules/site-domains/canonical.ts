/** Pure decision for a request host: serve it, send the visitor to the school's main address (308), or treat it as not ours.
 *  The row comes from the database (`site_domain_resolve`), never from request headers. */
export interface ResolvedDomain { tenant_id?: string; slug: string; hostname: string; primary_hostname: string; is_primary: boolean }
export type HostDecision = { action: "serve"; slug: string } | { action: "redirect"; to: string } | { action: "unknown" };

const HOST = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function decideHost(row: ResolvedDomain | null, path: string, requestHost?: string): HostDecision {
  if (!row) return { action: "unknown" };
  if (requestHost !== undefined && requestHost !== row.hostname) return { action: "unknown" }; // the row must be for the host asked about
  if (row.is_primary || row.primary_hostname === row.hostname) return { action: "serve", slug: row.slug };
  if (!HOST.test(row.primary_hostname) || row.primary_hostname.length > 253) return { action: "unknown" };
  const safe = path.startsWith("/") && !path.startsWith("//") && !path.includes("\\") ? path : "/";
  return { action: "redirect", to: `https://${row.primary_hostname}${safe}` };
}
