import type { Metadata } from "next";
import { loadPublicSite } from "@/lib/public-site/load";
import { AuroraMicrosite } from "./AuroraMicrosite";

export const dynamic = "force-dynamic";
type Props = { params: Promise<{ tenantSlug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const site = await loadPublicSite((await params).tenantSlug);
  return { title: `${site.profile.schoolName} | ${site.profile.board ?? "CBSE"} school`, description: site.profile.tagline ?? site.profile.description ?? `${site.profile.schoolName}, ${site.profile.campusCity ?? ""}`.trim() };
}

export default async function AuroraSchoolPage({ params }: Props) {
  const tenantSlug = (await params).tenantSlug;
  const site = await loadPublicSite(tenantSlug);
  return <AuroraMicrosite tenantSlug={tenantSlug} profile={site.profile} academics={site.academics} facilities={site.facilities} activities={site.activities} leadership={site.leadership} notices={site.notices} holidays={site.holidays} />;
}
