import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { call, type Rpc } from "@/lib/db/rpc";
import { PUBLIC_SLUG } from "@/lib/public-site/data";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { createRateLimiter, getClientIp, rateLimitHeaders } from "@/lib/security/rateLimiter";
import { getMediaProvider } from "@/lib/storage/mediaProvider";

const limiter = createRateLimiter({ limit: 300, windowMs: 60_000 });

/** Public details of ONE published asset: address, type, size in pixels, alt text and caption. Anything not published and copied answers 404. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ tenantSlug: string; id: string }> }) {
  const { tenantSlug, id } = await params;
  const rl = limiter.check(`site-asset:${getClientIp(request.headers)}`);
  if (!rl.allowed) return new NextResponse("Too many requests", { status: 429, headers: rateLimitHeaders(rl) });
  if (!PUBLIC_SLUG.test(tenantSlug) || !z.string().uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const tenant = await supabaseTenantStore.findTenantBySlug(tenantSlug);
  if (!tenant || tenant.status === "suspended") return new NextResponse("Not found", { status: 404 });
  const rows = await call<Array<{ public_key: string; mime_type: string; width: number | null; height: number | null; alt_text: string | null; caption: string | null }>>(createAdminClient() as unknown as Rpc, "site_public_asset", { p_tenant: tenant.id, p_asset: id }).catch(() => null);
  if (!rows) return new NextResponse("Unavailable", { status: 503 });
  const a = rows[0];
  if (!a) return new NextResponse("Not found", { status: 404 });
  return NextResponse.json({ url: getMediaProvider().publicUrl(tenant.id, a.public_key), mime_type: a.mime_type, width: a.width, height: a.height, alt_text: a.alt_text, caption: a.caption }, { headers: { "Cache-Control": "public, max-age=60, s-maxage=300" } });
}
