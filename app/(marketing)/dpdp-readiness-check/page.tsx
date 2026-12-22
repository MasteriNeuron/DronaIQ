import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { ChevronRight } from "lucide-react";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { ReadinessChecker } from "@/components/marketing/ReadinessChecker";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/dpdp-readiness-check",
  title: "DPDP May 2027 & CBSE Appendix IX Readiness Check",
  description: "A free 2-minute checklist for Indian schools: review readiness for DPDP (May 2027) child-data rules and CBSE Mandatory Public Disclosure in English or Hindi.",
  image: "governance",
});

export default function Page() {
  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <JsonLdScript
        data={buildBreadcrumbListSchema([
          { name: "Home", path: "/" },
          { name: "DPDP & CBSE Readiness Check", path: "/dpdp-readiness-check" },
        ])}
      />
      <nav aria-label="Breadcrumb" className="mb-4 flex justify-center text-xs text-dq-charcoal/70">
        <ol className="flex items-center gap-1.5">
          <li><Link href="/" className="hover:text-dq-navy hover:underline">Home</Link></li>
          <li className="flex items-center gap-1.5"><ChevronRight className="h-3 w-3" aria-hidden /><span className="font-semibold text-dq-navy" aria-current="page">DPDP &amp; CBSE Readiness Check</span></li>
        </ol>
      </nav>
      <h1 className="font-display drona-navy text-center text-3xl font-semibold md:text-4xl">Are you ready for DPDP (May 2027) and CBSE disclosure?</h1>
      <p className="text-muted mx-auto mt-2 mb-8 max-w-prose text-center">13 questions, about 2 minutes. Get a score and your top gaps, in English or हिन्दी.</p>
      <ReadinessChecker />
    </main>
  );
}
