import { isIP } from "node:net";
import { isSafeInternalPath } from "./safePath";

// Re-exported so auth code has one import for both concerns.
export { isSafeInternalPath };

export interface ProxyConfig {
  /** Number of trusted proxies that append to X-Forwarded-For. 0 = never trust XFF. */
  trustedProxyHops: number;
  /** Trust CF-Connecting-IP. Only enable when ALL traffic comes through Cloudflare. */
  trustCloudflareIp: boolean;
}

export function proxyConfigFromEnv(env: Record<string, string | undefined> = process.env): ProxyConfig {
  const hops = Number.parseInt(env.TRUSTED_PROXY_HOPS ?? "0", 10);
  return {
    trustedProxyHops: Number.isInteger(hops) && hops >= 0 && hops <= 10 ? hops : 0,
    trustCloudflareIp: env.TRUST_CLOUDFLARE_IP === "true",
  };
}

export const UNKNOWN_IP = "unknown";

type HeaderReader = { get(name: string): string | null };

/**
 * Resolves the client IP without trusting spoofable headers.
 * - Cloudflare mode: CF-Connecting-IP only.
 * - Otherwise: with N trusted hops, the client is the Nth entry from the RIGHT of
 *   X-Forwarded-For (everything left of it is client-controlled).
 * - Anything invalid collapses into one shared "unknown" bucket (fails closed).
 */
export function getClientIp(headers: HeaderReader, config: ProxyConfig = proxyConfigFromEnv()): string {
  if (config.trustCloudflareIp) {
    const cf = headers.get("cf-connecting-ip")?.trim();
    return cf && isIP(cf) ? cf : UNKNOWN_IP;
  }
  if (config.trustedProxyHops > 0) {
    const xff = headers.get("x-forwarded-for");
    if (xff) {
      const parts = xff.split(",").map((p) => p.trim()).filter(Boolean);
      const candidate = parts[parts.length - config.trustedProxyHops];
      if (candidate && isIP(candidate)) return candidate;
    }
  }
  return UNKNOWN_IP;
}

export interface RateLimitStore {
  /** Atomically increments the counter for `key` in the current window. */
  hit(key: string, windowMs: number, now: number): { count: number; resetAt: number };
}

export class MemoryRateLimitStore implements RateLimitStore {
  private readonly entries = new Map<string, { count: number; resetAt: number }>();
  constructor(private readonly maxKeys = 50_000) {}

  hit(key: string, windowMs: number, now: number) {
    let e = this.entries.get(key);
    if (!e || e.resetAt <= now) {
      if (this.entries.size >= this.maxKeys) this.prune(now);
      e = { count: 0, resetAt: now + windowMs };
      this.entries.set(key, e);
    }
    e.count += 1;
    return { count: e.count, resetAt: e.resetAt };
  }

  private prune(now: number) {
    for (const [k, v] of this.entries) if (v.resetAt <= now) this.entries.delete(k);
    // Still full: evict oldest-inserted entries so memory stays bounded.
    while (this.entries.size >= this.maxKeys) {
      const first = this.entries.keys().next();
      if (first.done) break;
      this.entries.delete(first.value);
    }
  }
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiterOptions {
  limit: number;
  windowMs: number;
  store?: RateLimitStore;
  now?: () => number;
}

export function createRateLimiter(opts: RateLimiterOptions) {
  const store = opts.store ?? new MemoryRateLimitStore();
  const now = opts.now ?? Date.now;
  return {
    check(key: string): RateLimitResult {
      const t = now();
      const { count, resetAt } = store.hit(key, opts.windowMs, t);
      return {
        allowed: count <= opts.limit,
        limit: opts.limit,
        remaining: Math.max(0, opts.limit - count),
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - t) / 1000)),
      };
    },
  };
}

export function rateLimitHeaders(r: RateLimitResult): Record<string, string> {
  return {
    "RateLimit-Limit": String(r.limit),
    "RateLimit-Remaining": String(r.remaining),
    ...(r.allowed ? {} : { "Retry-After": String(r.retryAfterSeconds) }),
  };
}
