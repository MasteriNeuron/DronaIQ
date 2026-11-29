import type { Metadata } from "next";
import { DisclosureTable } from "@/components/site/blocks/DisclosureBlock";
import { SiteFrame } from "@/components/site/SiteFrame";
import { loadSite, metadataFor, type SearchParams } from "@/lib/site/load";

type Props = { params: Promise<{ tenantSlug: string }>; searchParams: Promise<SearchParams> };
const PATH = "/mandatory-public-disclosure";

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const site = await loadSite((await params).tenantSlug, "disclosure", await searchParams);
  return metadataFor(site, PATH, "Mandatory Public Disclosure", "CBSE Appendix IX mandatory public disclosure: affiliation, documents, results, staff and infrastructure.");
}

export default async function DisclosurePage({ params, searchParams }: Props) {
  const site = await loadSite((await params).tenantSlug, "disclosure", await searchParams);
  return (
    <SiteFrame site={site}>
      <div className="mx-auto max-w-6xl px-4 py-12">
        <h1 className="text-3xl font-semibold text-primary">Mandatory Public Disclosure</h1>
        <p className="mt-2 text-muted">As per CBSE Affiliation Bye-Laws, Appendix IX. Documents are self-attested copies.</p>
        <div className="mt-8"><DisclosureTable env={site.env} /></div>
      </div>
    </SiteFrame>
  );
}
