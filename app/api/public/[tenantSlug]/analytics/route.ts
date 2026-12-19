import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { isSameOriginWrite } from "@/lib/api/errors";
import { findServablePublicTenant } from "@/lib/public-site/tenant";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { beacon, deviceClass, optedOut, visitorHash } from "@/lib/modules/site-analytics/collect";
import { createSiteAnalyticsService } from "@/lib/modules/site-analytics/service";

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
// Always the same empty answer: a visitor (or a probe) learns nothing about the school's settings or the outcome.
const done = () => new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });

/** Privacy-safe beacon. No cookie, no address, no user agent stored. Honors Do Not Track and Global Privacy Control. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ tenantSlug: string }> }) {
  if (!isSameOriginWrite(req.headers) || optedOut(req.headers)) return done();
  const { tenantSlug } = await ctx.params;
  const tenant = await findServablePublicTenant(tenantSlug, req.headers.get("host"));
  if (!tenant) return done();
  const ip = getClientIp(req.headers);
  if (!limiter.check(`analytics:${tenant.id}:${ip}`).allowed) return done();
  const parsed = beacon.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return done();
  const b = parsed.data, ua = req.headers.get("user-agent");
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  try {
    await createSiteAnalyticsService(createAdminClient() as unknown as Rpc).record({
      tenantId: tenant.id, event: b.event, page: b.page, referrerHost: b.referrer_host, source: b.utm_source, medium: b.utm_medium, campaign: b.utm_campaign,
      device: deviceClass(ua), visitor: visitorHash(process.env.AUDIT_IP_HASH_SECRET, day, tenant.id, ip, ua), consent: b.consent ?? null,
    });
  } catch { /* measurement must never affect a visitor */ }
  return done();
}
