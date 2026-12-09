import { json, errorResponse } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniService } from "@/lib/modules/alumni/service";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { tenantResolver } from "@/lib/tenant";

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });

/** Public directory: verified alumni who agreed to be listed. Never returns phone or email. */
export async function GET(req: Request): Promise<Response> {
  const ctx = await tenantResolver.resolve(req.headers.get("host"));
  if (!ctx || ctx.tenant.status === "suspended") return json({ error: "not_found" }, 404);
  const rl = limiter.check(`alumni-dir:${ctx.tenant.id}:${getClientIp(req.headers)}`);
  if (!rl.allowed) return json({ error: "rate_limited" }, 429, rateLimitHeaders(rl));
  try {
    const url = new URL(req.url);
    const items = await createAlumniService(createAdminClient()).directory(ctx.tenant.id, { passing_year: Number(url.searchParams.get("passing_year")) || undefined, q: url.searchParams.get("q") ?? undefined });
    return json({ items }, 200, rateLimitHeaders(rl));
  } catch (e) { return errorResponse(e); }
}
