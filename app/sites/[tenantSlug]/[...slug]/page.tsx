import type { Metadata } from "next";
import { BlockRenderer } from "@/components/site/BlockRenderer";
import { SiteFrame } from "@/components/site/SiteFrame";
import { loadSite, metadataFor, type SearchParams } from "@/lib/site/load";

type Props = { params: Promise<{ tenantSlug: string; slug: string[] }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { tenantSlug, slug } = await params;
  const site = await loadSite(tenantSlug, slug.join("/"), await searchParams);
  return metadataFor(site, `/${slug.join("/")}`, site.page?.title ?? "");
}

export default async function TenantPage({ params, searchParams }: Props) {
  const { tenantSlug, slug } = await params;
  const site = await loadSite(tenantSlug, slug.join("/"), await searchParams);
  return <SiteFrame site={site}><BlockRenderer blocks={site.blocks} env={site.env} /></SiteFrame>;
}
