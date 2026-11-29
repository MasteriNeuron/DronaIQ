import { DisclosureTable } from "@/components/site/blocks/DisclosureBlock";
import { SchoolFrame, resolveSchoolTheme } from "@/components/site/school/SchoolSite";
import { loadDemoSite, type SearchParams } from "@/lib/site/load";

export const dynamic = "force-dynamic";

export default async function DemoDisclosure({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  const site = await loadDemoSite("disclosure", sp);
  return (
    <SchoolFrame theme={resolveSchoolTheme(sp.theme)}>
      <div className="site-tex-ruled">
        <div className="mx-auto max-w-7xl px-4 py-14">
          <p className="site-eyebrow">Compliance</p>
          <h1 className="site-h2 mt-3 text-primary">Mandatory Public Disclosure</h1>
          <p className="mt-2 text-muted">As per CBSE Affiliation Bye-Laws, Appendix IX. Sample disclosure data for the DronaIQ demo school. Documents are self-attested copies.</p>
          <div className="mt-8"><DisclosureTable env={site.env} /></div>
        </div>
      </div>
    </SchoolFrame>
  );
}
