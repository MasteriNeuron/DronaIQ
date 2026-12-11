import type { Metadata } from "next";
import { loadPublicSite } from "@/lib/public-site/load";
import { requireSiteContext } from "@/lib/site/context";
import { canonicalOrigin } from "@/lib/seo/site";
import { AuroraMicrosite } from "./AuroraMicrosite";
import { AiraMount } from "@/components/aira/AiraMount";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ tenantSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { tenantSlug } = await params;
  const [ctx, site] = await Promise.all([requireSiteContext(tenantSlug), loadPublicSite(tenantSlug)]);
  const origin = canonicalOrigin(ctx.tenant, process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in");
  const url = `${origin}/aurora`;
  const title = `${site.profile.schoolName} | ${site.profile.board ?? "CBSE"} school`;
  const description = site.profile.tagline ?? site.profile.description ?? `${site.profile.schoolName}, ${site.profile.campusCity ?? ""}`.trim();
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: { title, description, url, siteName: site.profile.schoolName, type: "website" },
    robots: { index: true, follow: true },
  };
}

export default async function AuroraSchoolPage({ params }: Props) {
  const tenantSlug = (await params).tenantSlug;
  const [site, ctx] = await Promise.all([loadPublicSite(tenantSlug), requireSiteContext(tenantSlug)]);
  return (
    <>
      <AuroraMicrosite tenantSlug={tenantSlug} profile={site.profile} academics={site.academics} facilities={site.facilities} activities={site.activities} leadership={site.leadership} notices={site.notices} holidays={site.holidays} showPublicChatbot={false} />
      {ctx.isActive("aira_assistant") ? <AiraMount tenantId={ctx.tenant.id} tenantSlug={ctx.tenant.slug} schoolName={ctx.tenant.name} sitePaletteId="saffron-navy" /> : null}
    </>
  );
}
