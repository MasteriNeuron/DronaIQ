/** Pure decision for a request host: serve it, send the visitor to the school's main address (308), or treat it as not ours. */
export interface ResolvedDomain { slug: string; hostname: string; primary_hostname: string; is_primary: boolean }
export type HostDecision = { action: "serve"; slug: string } | { action: "redirect"; to: string } | { action: "unknown" };

export function decideHost(row: ResolvedDomain | null, path: string): HostDecision {
  if (!row) return { action: "unknown" };
  if (row.is_primary || row.primary_hostname === row.hostname) return { action: "serve", slug: row.slug };
  const safe = path.startsWith("/") && !path.startsWith("//") ? path : "/";
  return { action: "redirect", to: `https://${row.primary_hostname}${safe}` };
}
