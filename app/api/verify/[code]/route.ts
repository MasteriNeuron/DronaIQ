import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCredentialsService } from "@/lib/modules/credentials/service";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { tenantResolver } from "@/lib/tenant";

const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });

/** Public: anyone who scans the QR on a card. School is chosen by the host, never by the caller. Returns only name, class and role. */
export async function GET(req: Request, next: { params: Promise<{ code: string }> }): Promise<Response> {
  const ctx = await tenantResolver.resolve(req.headers.get("host"));
  if (!ctx || ctx.tenant.status === "suspended") return json({ error: "not_found" }, 404);
  const rl = limiter.check(`verify:${ctx.tenant.id}:${getClientIp(req.headers)}`);
  if (!rl.allowed) return json({ error: "rate_limited" }, 429, rateLimitHeaders(rl));
  try {
    const { code } = await next.params;
    const out = await createCredentialsService(createAdminClient()).publicVerify(ctx.tenant.id, code);
    return json(out, 200, rateLimitHeaders(rl));
  } catch {
    return json({ error: "server_error" }, 500);
  }
}
