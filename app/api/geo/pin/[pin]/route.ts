import { json } from "@/lib/api/errors";
import { lookupPin } from "@/lib/forms/pin-lookup.server";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";

const limiter = createRateLimiter({ limit: 40, windowMs: 60_000 });

/** Public: the state and districts for an Indian PIN, so a form can fill them in and refuse a PIN from elsewhere. */
export async function GET(req: Request, next: { params: Promise<{ pin: string }> }): Promise<Response> {
  const rl = limiter.check(`geo-pin:${getClientIp(req.headers)}`);
  if (!rl.allowed) return json({ error: "rate_limited" }, 429, rateLimitHeaders(rl));
  const { pin } = await next.params;
  if (!/^\d{6}$/.test(pin)) return json({ found: false, pin }, 200, rateLimitHeaders(rl));
  const info = await lookupPin(pin);
  return json(info, 200, { ...rateLimitHeaders(rl), "Cache-Control": "public, max-age=86400" });
}
