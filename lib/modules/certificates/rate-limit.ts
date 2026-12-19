import { MemoryRateLimitStore, type RateLimitResult } from "@/lib/security/rateLimiter";

export type RateLimitScope = "distributed" | "process_local";

export interface DistributedRateLimitResult extends RateLimitResult {
  scope: RateLimitScope;
}

export interface AsyncRateLimitStore {
  readonly scope: RateLimitScope;
  hit(key: string, windowMs: number, now: number): Promise<{ count: number; resetAt: number }>;
}

/**
 * Upstash-compatible REST Redis store for multi-instance shared rate limiting.
 * Uses only explicitly provided endpoint/token config; never reads arbitrary files.
 */
export function createUpstashRestRateLimitStore(config: {
  restUrl: string;
  restToken: string;
  prefix?: string;
  fetchImpl?: typeof fetch;
}): AsyncRateLimitStore {
  const base = config.restUrl.replace(/\/$/, "");
  const prefix = config.prefix ?? "dq:cert-verify";
  const f = config.fetchImpl ?? fetch;

  return {
    scope: "distributed",
    async hit(key, windowMs, now) {
      const windowSec = Math.max(1, Math.ceil(windowMs / 1000));
      const bucket = Math.floor(now / windowMs);
      const redisKey = `${prefix}:${bucket}:${key}`;
      const res = await f(`${base}/pipeline`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.restToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify([
          ["INCR", redisKey],
          ["EXPIRE", redisKey, String(windowSec + 5)],
        ]),
        signal: AbortSignal.timeout(2_000),
      });
      if (!res.ok) throw new Error(`rate_limit_store_http_${res.status}`);
      const json = (await res.json()) as Array<{ result?: number }>;
      const count = Number(json[0]?.result ?? 1);
      return { count, resetAt: (bucket + 1) * windowMs };
    },
  };
}

/**
 * Shared rate-limiter wrapper with honest scope reporting:
 * - Uses distributed store when configured and reachable (`scope: "distributed"`).
 * - Falls back cleanly to process-local `MemoryRateLimitStore` (`scope: "process_local"`)
 *   when unconfigured or temporarily unreachable, so callers never silently assume global enforcement.
 */
export function createCertificateVerifyRateLimiter(opts: {
  limit: number;
  windowMs: number;
  distributedStore?: AsyncRateLimitStore | null;
  fallbackStore?: MemoryRateLimitStore;
  now?: () => number;
}) {
  const fallback = opts.fallbackStore ?? new MemoryRateLimitStore();
  const now = opts.now ?? Date.now;

  return {
    async check(key: string): Promise<DistributedRateLimitResult> {
      const t = now();
      if (opts.distributedStore) {
        try {
          const { count, resetAt } = await opts.distributedStore.hit(key, opts.windowMs, t);
          return {
            allowed: count <= opts.limit,
            limit: opts.limit,
            remaining: Math.max(0, opts.limit - count),
            retryAfterSeconds: Math.max(1, Math.ceil((resetAt - t) / 1000)),
            scope: opts.distributedStore.scope,
          };
        } catch {
          // Fall back explicitly to process-local store if distributed store is unavailable.
        }
      }
      const { count, resetAt } = fallback.hit(key, opts.windowMs, t);
      return {
        allowed: count <= opts.limit,
        limit: opts.limit,
        remaining: Math.max(0, opts.limit - count),
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - t) / 1000)),
        scope: "process_local",
      };
    },
  };
}

export function certificateVerifyRateLimitHeaders(r: DistributedRateLimitResult): Record<string, string> {
  return {
    "RateLimit-Limit": String(r.limit),
    "RateLimit-Remaining": String(r.remaining),
    "X-RateLimit-Scope": r.scope,
    ...(r.allowed ? {} : { "Retry-After": String(r.retryAfterSeconds) }),
  };
}
