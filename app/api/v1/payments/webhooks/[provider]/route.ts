import { createAdminClient } from "@/lib/supabase/admin";
import { json } from "@/lib/api/errors";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { failureRecorder } from "@/lib/modules/payments-refunds/dues";
import { createPlatformOrderChecker, createPlatformWebhook } from "@/lib/modules/billing/service";
import { resolvePlatformRazorpayCredentials } from "@/lib/modules/payments-refunds/gateway";
import { handleGatewayWebhook } from "@/lib/modules/payments-refunds/service";

const limiter = createRateLimiter({ limit: 300, windowMs: 60_000 });

/** Gateway callback. No cookie and no CSRF check: the HMAC signature over the raw body is the authentication. Always answers JSON. */
export async function POST(req: Request, next: { params: Promise<{ provider: string }> }): Promise<Response> {
  if (!limiter.check(getClientIp(req.headers)).allowed) return json({ error: "rate_limited" }, 429);
  const { provider } = await next.params;
  const rawBody = await req.text();
  const admin = createAdminClient();
  const platformRazorpaySecret = provider === "razorpay" ? resolvePlatformRazorpayCredentials().webhookSecret : undefined;
  const res = await handleGatewayWebhook(admin, {
    platform: createPlatformWebhook(admin),
    platformOrderCheck: createPlatformOrderChecker(admin),
    onFailed: failureRecorder(admin),
    provider, rawBody, headers: req.headers,
    secrets: { razorpay: process.env.RAZORPAY_WEBHOOK_SECRET, cashfree: process.env.CASHFREE_WEBHOOK_SECRET },
    platformRazorpaySecret,
  });
  return json(res.body, res.status);
}
