import { requireSiteContext } from "@/lib/site/context";
import { buildRobotsTxt, canonicalOrigin } from "@/lib/seo/site";

export async function GET(_req: Request, { params }: { params: Promise<{ tenantSlug: string }> }) {
  const ctx = await requireSiteContext((await params).tenantSlug);
  const origin = canonicalOrigin(ctx.tenant, process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in");
  return new Response(buildRobotsTxt(origin), { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
