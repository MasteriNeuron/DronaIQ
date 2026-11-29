import type { Metadata } from "next";
import { BlockRenderer } from "@/components/site/BlockRenderer";
import { SiteFrame } from "@/components/site/SiteFrame";
import { loadSite, metadataFor, type SearchParams } from "@/lib/site/load";

type Props = { params: Promise<{ tenantSlug: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const site = await loadSite((await params).tenantSlug, "", await searchParams);
  return metadataFor(site, "/", "Home");
}

export default async function TenantHome({ params, searchParams }: Props) {
  const site = await loadSite((await params).tenantSlug, "", await searchParams);
  return <SiteFrame site={site}><BlockRenderer blocks={site.blocks} env={site.env} /></SiteFrame>;
}
