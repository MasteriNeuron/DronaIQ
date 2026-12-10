import { json, errorResponse, isSameOriginWrite, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createAlumniService } from "@/lib/modules/alumni/service";
import { requirePlugin } from "@/lib/entitlements";
import { entitlementErrorResponse } from "@/lib/entitlements/guard";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { tenantResolver } from "@/lib/tenant";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { PUBLIC_SLUG } from "@/lib/public-site/data";

const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

/** Public alumni sign-up. The school comes from the host; the form cannot name another school. */
export async function POST(req: Request): Promise<Response> {
  if (!isSameOriginWrite(req.headers)) return json({ error: "forbidden" }, 403);
  // The school comes from its own host, or on dronaiq.in/s/<slug> from ?school= (the platform host names no school).
  let ctx = await tenantResolver.resolve(req.headers.get("host"));
  if (!ctx) {
    const slug = new URL(req.url).searchParams.get("school") ?? "";
    const tenant = PUBLIC_SLUG.test(slug) ? await supabaseTenantStore.findTenantBySlug(slug) : null;
    if (tenant) ctx = { tenant, themeId: tenant.themeId, entitlements: {} };
  }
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
