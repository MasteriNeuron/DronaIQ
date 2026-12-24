import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { PUBLIC_SLUG } from "@/lib/public-site/data";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

/** Circulars a principal has explicitly made public: title, text, category and dates only. No attachments, no internal ids. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const rl = limiter.check(`site-circ:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too many requests", { status: 429, headers: rateLimitHeaders(rl) });
  if (!PUBLIC_SLUG.test(tenantSlug)) return new NextResponse("Not found", { status: 404 });
  const tenant = await supabaseTenantStore.findTenantBySlug(tenantSlug);
  if (!tenant || tenant.status === "suspended") return new NextResponse("Not found", { status: 404 });
  const n = (k: string, d: number) => { const v = Number.parseInt(request.nextUrl.searchParams.get(k) ?? "", 10); return Number.isInteger(v) && v >= 0 ? v : d; };
  const items = await createSitePublishingService(createAdminClient() as unknown as Rpc).publicCirculars(tenant.id, Math.min(n("limit", 20), 100), n("offset", 0)).catch(() => null);
  if (!items) return new NextResponse("Unavailable", { status: 503 });
  return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
}
