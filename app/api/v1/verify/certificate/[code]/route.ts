import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json } from "@/lib/api/errors";
import { hashIp } from "@/lib/audit/log";
import { getClientIp } from "@/lib/security/rateLimiter";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";
import {
  certificateVerifyRateLimitHeaders,
  createCertificateVerifyRateLimiter,
  createUpstashRestRateLimitStore,
} from "@/lib/modules/certificates/rate-limit";

const distributedStore =
  process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN
    ? createUpstashRestRateLimitStore({
        restUrl: process.env.UPSTASH_REDIS_REST_URL,
        restToken: process.env.UPSTASH_REDIS_REST_TOKEN,
      })
    : null;

const limiter = createCertificateVerifyRateLimiter({
  limit: 20,
  windowMs: 60_000,
  distributedStore,
});

/**
 * Public QR verification (Module 1 integration contract v2.0).
 * Accepts either a v2 unpredictable SHA-256-hashed token (`DQT_...`) or a legacy
 * verification code (`DQ-XXXX-XXXX-XXXX`). Minimum-disclosure by default (no student
 * name/class exposed unless school explicitly configures `named_with_basis`).
 * Rate-limit scope (`distributed` vs `process_local`) is honestly reported via `X-RateLimit-Scope`.
 */
export async function GET(req: Request, next: { params: Promise<{ code: string }> }): Promise<Response> {
  try {
    const ip = getClientIp(req.headers);
    const rl = await limiter.check(ip);
    if (!rl.allowed) {
      return json({ error: "rate_limited" }, 429, {
        ...certificateVerifyRateLimitHeaders(rl),
        "Cache-Control": "no-store, max-age=0",
      });
    }
    const { code } = await next.params;
    const secret = process.env.AUDIT_IP_HASH_SECRET;
    const result = await createCertificateLifecycleService(createAdminClient()).verifyPublicV2(
      code,
      secret ? hashIp(ip, secret) : null,
      req.headers.get("user-agent"),
    );
    return json(result, 200, {
      ...certificateVerifyRateLimitHeaders(rl),
      "Cache-Control": "no-store, max-age=0",
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) {
      return errorResponse(e);
    }
    return errorResponse(e);
  }
}
