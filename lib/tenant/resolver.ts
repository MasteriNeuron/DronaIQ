import type { EntitlementRecord, TenantContext, TenantStore } from "./types";

const HOST_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$/;
export const RESERVED_SLUGS = new Set(["www", "app", "api", "admin", "auth", "mail", "static", "assets", "cdn"]);

/** Lowercases, strips port / trailing dot, and rejects anything that is not a plain hostname. */
export function normalizeHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const first = raw.split(",")[0]?.trim().toLowerCase() ?? "";
  const noPort = first.replace(/:\d{1,5}$/, "").replace(/\.$/, "");
  return HOST_RE.test(noPort) ? noPort : null;
}

export type HostTarget = { kind: "slug"; slug: string } | { kind: "custom_domain"; domain: string } | { kind: "none" };

/** abcschool.dronaiq.in -> slug; abcschool.edu.in -> custom domain; bare platform domain -> none. */
export function parseTenantHost(host: string | null, platformRoot = "dronaiq.in"): HostTarget {
  if (!host) return { kind: "none" };
  const root = platformRoot.toLowerCase();
  if (host === root) return { kind: "none" };
  for (const suffix of [`.${root}`, ".localhost"]) {
    if (host.endsWith(suffix)) {
      const label = host.slice(0, -suffix.length);
      if (label.includes(".") || RESERVED_SLUGS.has(label)) return { kind: "none" };
      return { kind: "slug", slug: label };
    }
  }
  if (host === "localhost") return { kind: "none" };
  return { kind: "custom_domain", domain: host };
}

export function isEntitlementActive(e: EntitlementRecord | undefined, now: Date = new Date()): boolean {
  if (!e || !e.enabled) return false;
  return e.validUntil === null || new Date(e.validUntil).getTime() > now.getTime();
}

interface CacheEntry { value: TenantContext | null; expiresAt: number }

export interface ResolverOptions {
  store: TenantStore;
  platformRoot?: string;
  ttlMs?: number;
  negativeTtlMs?: number;
  now?: () => number;
  maxEntries?: number;
}

export function createTenantResolver(opts: ResolverOptions) {
  const ttl = opts.ttlMs ?? 30_000;
  const negTtl = opts.negativeTtlMs ?? 10_000;
  const now = opts.now ?? Date.now;
  const max = opts.maxEntries ?? 5_000;
  const cache = new Map<string, CacheEntry>();

  async function load(target: HostTarget): Promise<TenantContext | null> {
    if (target.kind === "none") return null;
    const tenant =
      target.kind === "slug"
        ? await opts.store.findTenantBySlug(target.slug)
        : await opts.store.findTenantByCustomDomain(target.domain);
    if (!tenant) return null;
    const rows = await opts.store.listEntitlements(tenant.id);
    return {
      tenant,
      themeId: tenant.themeId,
      entitlements: Object.fromEntries(rows.map((r) => [r.pluginKey, r])),
    };
  }

  return {
    async resolve(hostHeader: string | null | undefined): Promise<TenantContext | null> {
      const host = normalizeHost(hostHeader);
      const target = parseTenantHost(host, opts.platformRoot ?? process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in");
      if (target.kind === "none" || !host) return null;
      const hit = cache.get(host);
      if (hit && hit.expiresAt > now()) return hit.value;
      const value = await load(target);
      if (cache.size >= max) cache.delete(cache.keys().next().value as string);
      cache.set(host, { value, expiresAt: now() + (value ? ttl : negTtl) });
      return value;
    },
    invalidate(tenantId?: string) {
      if (!tenantId) return cache.clear();
      for (const [k, v] of cache) if (v.value?.tenant.id === tenantId) cache.delete(k);
    },
  };
}
