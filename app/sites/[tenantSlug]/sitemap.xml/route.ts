import { requireSiteContext } from "@/lib/site/context";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";
import { renderSitemapXml, schoolOrigin, selectSitemapEntries } from "@/lib/modules/site-publishing/sitemap";

/**
 * Only what a visitor can open today: published pages that allow indexing, the disclosure page when it has approved content, and
 * authorised circulars once their route exists. Paths come from the database, the origin from the VERIFIED domain; drafts, redirected
 * old paths, withdrawn and expired items are filtered out in SQL. Kept for at most 15 minutes by the CDN; a withdrawal also purges it.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ tenantSlug: string }> }) {
  const ctx = await requireSiteContext((await params).tenantSlug);
  const svc = createSitePublishingService(createAdminClient() as unknown as Rpc);
  const [rows, domain] = await Promise.all([svc.sitemapRows(ctx.tenant.id), svc.publicDomain(ctx.tenant.id)]);
  if (!domain) return new Response("Not found", { status: 404 });
  // The disclosure page is rendered whenever the school has switched that block on, so it stays listed as before.
  const entries = selectSitemapEntries(rows, undefined, ctx.isActive("cbse_disclosure") ? ["/mandatory-public-disclosure"] : []);
  return new Response(renderSitemapXml(schoolOrigin(domain), entries), {
    headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=300, s-maxage=900" },
  });
}
