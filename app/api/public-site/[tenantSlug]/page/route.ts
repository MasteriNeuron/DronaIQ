import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { PUBLIC_SLUG } from "@/lib/public-site/data";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

/**
 * Public read of one PUBLISHED page: title, SEO and blocks only. The school comes from the path and is looked up server-side;
 * drafts, unpublished and expired pages return 404, and nothing from student, guardian or staff tables is reachable here.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const rl = limiter.check(`site-page:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too many requests", { status: 429, headers: rateLimitHeaders(rl) });
  const slug = request.nextUrl.searchParams.get("slug") ?? "";
  const locale = request.nextUrl.searchParams.get("locale") ?? "en";
  if (!PUBLIC_SLUG.test(tenantSlug) || !/^([a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*)?$/.test(slug) || !/^[a-z]{2}(-[A-Z]{2})?$/.test(locale)) return new NextResponse("Not found", { status: 404 });
  const tenant = await supabaseTenantStore.findTenantBySlug(tenantSlug);
  if (!tenant || tenant.status === "suspended") return new NextResponse("Not found", { status: 404 });
  const page = await createSitePublishingService(createAdminClient() as unknown as Rpc).publicPage(tenant.id, slug, locale).catch(() => null);
  if (!page) return new NextResponse("Not found", { status: 404 });
  return NextResponse.json(page, { headers: { "Cache-Control": "public, max-age=60, s-maxage=60, stale-while-revalidate=300" } });
}
