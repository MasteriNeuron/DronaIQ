import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { PUBLIC_SLUG } from "@/lib/public-site/data";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });

/** Disclosures that are approved, still unchanged since approval, public and unexpired. Documents appear only when approved as public https links. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = await params;
  const rl = limiter.check(`site-disc:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too many requests", { status: 429, headers: rateLimitHeaders(rl) });
  if (!PUBLIC_SLUG.test(tenantSlug)) return new NextResponse("Not found", { status: 404 });
  const tenant = await supabaseTenantStore.findTenantBySlug(tenantSlug);
  if (!tenant || tenant.status === "suspended") return new NextResponse("Not found", { status: 404 });
  const items = await createSitePublishingService(createAdminClient() as unknown as Rpc).publicDisclosures(tenant.id).catch(() => null);
  if (!items) return new NextResponse("Unavailable", { status: 503 });
  return NextResponse.json({ items }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
}
