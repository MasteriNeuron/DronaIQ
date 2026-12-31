import { json, errorResponse, isSameOriginWrite, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniService } from "@/lib/modules/alumni/service";
import { requirePlugin } from "@/lib/entitlements";
import { entitlementErrorResponse } from "@/lib/entitlements/guard";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { tenantResolver } from "@/lib/tenant";

const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

/** Public alumni sign-up. The school comes from the host; the form cannot name another school. */
export async function POST(req: Request): Promise<Response> {
  if (!isSameOriginWrite(req.headers)) return json({ error: "forbidden" }, 403);
  const ctx = await tenantResolver.resolve(req.headers.get("host"));
  if (!ctx || ctx.tenant.status === "suspended") return json({ error: "not_found" }, 404);
  const rl = limiter.check(`alumni:${ctx.tenant.id}:${getClientIp(req.headers)}`);
  if (!rl.allowed) return json({ error: "rate_limited" }, 429, rateLimitHeaders(rl));
  try {
    await requirePlugin(ctx.tenant.id, "website_core");
    const body = await readJson(req);
    // A filled honeypot gets a normal-looking reply and nothing is stored.
    if (body && typeof body === "object" && typeof (body as { company_url?: unknown }).company_url === "string" && (body as { company_url: string }).company_url.length > 0) return json({ status: "pending" }, 201);
    const out = await createAlumniService(createAdminClient()).submit(ctx.tenant.id, body);
    return json({ status: out.status, completeness: out.completeness }, 201, rateLimitHeaders(rl));
  } catch (e) {
    const r = entitlementErrorResponse(e);
    return (r as Response | null) ?? errorResponse(e);
  }
}
