import type { TenantContext } from "./types";
import { normalizeHost, parseTenantHost } from "./resolver";

export type HostRoute =
  | { kind: "platform" }
  | { kind: "tenant"; slug: string; ctx: TenantContext }
  | { kind: "not_found" };

export interface RoutingOptions {
  resolve: (host: string) => Promise<TenantContext | null>;
  platformRoot?: string;
  /** Extra hostnames served as the platform (dev, preview deployments). */
  extraPlatformHosts?: string[];
}

/**
 * dronaiq.in / www.dronaiq.in      -> platform
 * <slug>.dronaiq.in / verified custom domain on a trial|active tenant -> tenant
 * anything else (unknown host, suspended tenant) -> not_found
 * Nothing about the tenant (id, status) is exposed in the result of a miss.
 */
export async function decideHostRoute(hostHeader: string | null | undefined, opts: RoutingOptions): Promise<HostRoute> {
  const root = (opts.platformRoot ?? "dronaiq.in").toLowerCase();
  const host = normalizeHost(hostHeader);
  if (!host) return { kind: "not_found" };

  const platformHosts = new Set([root, `www.${root}`, "localhost", ...(opts.extraPlatformHosts ?? []).map((h) => h.toLowerCase())]);
  if (platformHosts.has(host)) return { kind: "platform" };

  const target = parseTenantHost(host, root);
  if (target.kind === "none") {
    // Reserved platform subdomains (app., admin., api.…) belong to the platform.
    return host.endsWith(`.${root}`) ? { kind: "platform" } : { kind: "not_found" };
  }
  const ctx = await opts.resolve(host);
  if (!ctx || ctx.tenant.status === "suspended") return { kind: "not_found" };
  return { kind: "tenant", slug: ctx.tenant.slug, ctx };
}

/** Pure path rewrite used by the proxy: "/" -> "/sites/abc", "/x?y" handled by the caller. */
export function tenantRewritePath(slug: string, pathname: string): string {
  return `/sites/${slug}${pathname === "/" ? "" : pathname}`;
}
