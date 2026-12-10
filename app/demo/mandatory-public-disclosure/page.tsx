import type { Metadata } from "next";
import { DisclosureTable } from "@/components/site/blocks/DisclosureBlock";
import { SiteFrame } from "@/components/site/SiteFrame";
import { loadDemoSite, type SearchParams } from "@/lib/site/load";
import { canonicalUrl } from "@/lib/seo/platform";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Sample CBSE Mandatory Public Disclosure",
  description: "Sample CBSE Appendix IX public disclosure page for the DronaIQ demo school.",
  alternates: { canonical: canonicalUrl("/demo/mandatory-public-disclosure") },
  robots: { index: false, follow: true },
};

export default async function DemoDisclosure({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const site = await loadDemoSite("disclosure", await searchParams);
  return (
    <SiteFrame site={site}>
      <div className="mx-auto max-w-6xl px-4 py-12">
        <h1 className="text-3xl font-semibold text-primary">Mandatory Public Disclosure</h1>
        <p className="mt-2 text-muted">Sample data. As per CBSE Affiliation Bye-Laws, Appendix IX. Documents are self-attested copies.</p>
        <div className="mt-8"><DisclosureTable env={site.env} /></div>
      </div>
    </SiteFrame>
  );
}
