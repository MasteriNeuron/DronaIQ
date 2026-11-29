import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json } from "@/lib/api/errors";
import { hashIp } from "@/lib/audit/log";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { createCertificatesService } from "@/lib/modules/certificates/service";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

/**
 * Public QR verification. No login, so: per-IP rate limit, only non-PII fields are returned (name, class, serial, status,
 * school), the caller's IP is stored only as a keyed hash, and every visit is logged with the real tamper result.
 */
export async function GET(req: Request, next: { params: Promise<{ code: string }> }): Promise<Response> {
  try {
    const ip = getClientIp(req.headers);
    if (!limiter.check(ip).allowed) throw new ApiError(429, "rate_limited");
    const { code } = await next.params;
    // Without a configured secret the visit is logged without an IP (never with an unkeyed hash).
    const secret = process.env.AUDIT_IP_HASH_SECRET;
    const result = await createCertificatesService(createAdminClient()).verifyPublic(code, secret ? hashIp(ip, secret) : null, req.headers.get("user-agent"));
    return json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
