import { MemoryRateLimitStore, type RateLimitResult } from "@/lib/security/rateLimiter";

export type RateLimitScope = "distributed" | "process_local" | "distributed_unavailable";

export interface DistributedRateLimitResult extends RateLimitResult {
  scope: RateLimitScope;
  /** True only when a configured distributed store failed and strict fail-closed mode rejected the request. */
  storeUnavailable?: boolean;
}

export interface AsyncRateLimitStore {
  readonly scope: "distributed";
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
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): AsyncRateLimitStore {
  const base = config.restUrl.replace(/\/$/, "");
  const prefix = config.prefix ?? "dq:cert-verify";
  const timeoutMs = config.timeoutMs ?? 2_000;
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
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw new Error(`rate_limit_store_http_${res.status}`);
      const json = (await res.json()) as Array<{ result?: number; error?: string }>;
      if (!Array.isArray(json) || json[0]?.error || json[0]?.result === undefined) {
        throw new Error("rate_limit_store_invalid_response");
      }
      const count = Number(json[0].result);
      if (!Number.isFinite(count) || count < 1) {
        throw new Error("rate_limit_store_invalid_count");
      }
      return { count, resetAt: (bucket + 1) * windowMs };
    },
  };
}

/**
 * Shared rate-limiter wrapper with strict production behaviour and honest scope reporting:
 * - When `distributedStore` is configured and reachable -> `scope: "distributed"`.
 * - When `distributedStore` is configured and FAILS:
 *   - `onDistributedError: "fail_closed"` (default in production) -> rejects with
 *     `storeUnavailable: true`, `scope: "distributed_unavailable"`, HTTP 503.
 *     Never silently pretends process-local memory is equivalent to distributed limiting.
 *   - `onDistributedError: "fallback_local"` (explicit opt-in for non-prod/dev) ->
 *     falls back to `MemoryRateLimitStore` tagged `scope: "process_local"`.
 * - When no `distributedStore` is configured -> uses `MemoryRateLimitStore` tagged `scope: "process_local"`.
 */
export function createCertificateVerifyRateLimiter(opts: {
  limit: number;
  windowMs: number;
  distributedStore?: AsyncRateLimitStore | null;
  onDistributedError?: "fail_closed" | "fallback_local";
  fallbackStore?: MemoryRateLimitStore;
  now?: () => number;
}) {
  const fallback = opts.fallbackStore ?? new MemoryRateLimitStore();
  const now = opts.now ?? Date.now;
  const onError = opts.onDistributedError ?? "fail_closed";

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
            scope: "distributed",
          };
        } catch {
          if (onError === "fail_closed") {
            return {
              allowed: false,
              limit: opts.limit,
              remaining: 0,
              retryAfterSeconds: 5,
              scope: "distributed_unavailable",
              storeUnavailable: true,
            };
          }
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
