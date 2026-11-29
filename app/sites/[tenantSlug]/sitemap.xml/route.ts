import { requireSiteContext } from "@/lib/site/context";
import { supabaseSiteRepository } from "@/lib/site/repository";
import { buildSitemapXml, canonicalOrigin, pagePath } from "@/lib/seo/site";

export async function GET(_req: Request, { params }: { params: Promise<{ tenantSlug: string }> }) {
  const ctx = await requireSiteContext((await params).tenantSlug);
  const pages = await supabaseSiteRepository.listPublishedPages(ctx.tenant.id);
  const origin = canonicalOrigin(ctx.tenant, process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in");
  const entries = pages.map((p) => ({ path: pagePath(p.slug), lastmod: p.updatedAt }));
  if (ctx.isActive("cbse_disclosure")) entries.push({ path: "/mandatory-public-disclosure", lastmod: undefined as never });
  return new Response(buildSitemapXml(origin, entries), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300, s-maxage=3600" },
  });
}
