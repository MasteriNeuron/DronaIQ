import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json } from "@/lib/api/errors";
import { hashIp } from "@/lib/audit/log";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

/**
 * Public QR verification (Module 1 integration contract v2.0).
 * Accepts either a v2 unpredictable SHA-256-hashed token (`DQT_...`) or a legacy
 * verification code (`DQ-XXXX-XXXX-XXXX`). Rate-limited, strictly non-PII, keyed IP hash,
 * and records every scan with the constant-time tamper verification result.
 */
export async function GET(req: Request, next: { params: Promise<{ code: string }> }): Promise<Response> {
  try {
    const ip = getClientIp(req.headers);
    const rl = limiter.check(ip);
    if (!rl.allowed) throw new ApiError(429, "rate_limited");
    const { code } = await next.params;
    const secret = process.env.AUDIT_IP_HASH_SECRET;
    const result = await createCertificateLifecycleService(createAdminClient()).verifyPublicV2(
      code,
      secret ? hashIp(ip, secret) : null,
      req.headers.get("user-agent"),
    );
    return json(result, 200, {
      ...rateLimitHeaders(rl),
      "Cache-Control": "no-store, max-age=0",
    });
  } catch (e) {
    return errorResponse(e);
  }
}
