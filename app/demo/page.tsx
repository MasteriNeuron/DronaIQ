import type { Metadata } from "next";
import { BlockRenderer } from "@/components/site/BlockRenderer";
import { SiteFrame } from "@/components/site/SiteFrame";
import { loadDemoSite, type SearchParams } from "@/lib/site/load";
import { DESIGN_COMBINATIONS, LAYOUT_COUNT, PALETTE_COUNT } from "@/lib/site/design";
import { canonicalUrl } from "@/lib/seo/platform";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Live Demo School",
  description: `Try the Drona Public School sample website in any of ${LAYOUT_COUNT} layouts and ${PALETTE_COUNT} colour palettes (${DESIGN_COMBINATIONS.toLocaleString("en-IN")} designs).`,
  alternates: { canonical: canonicalUrl("/demo") },
  robots: { index: false, follow: true },
};

/** Public sandbox on the platform host: the sample school (demo-cbse) in any layout and palette via ?layout=&palette=. */
export default async function DemoHome({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const site = await loadDemoSite("", await searchParams);
  return <SiteFrame site={site}><BlockRenderer blocks={site.blocks} env={site.env} /></SiteFrame>;
}
