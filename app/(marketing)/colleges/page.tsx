import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { waLink } from "@/lib/marketing/site";

// Isolated from the schools funnel: not linked from the homepage, not in the sitemap, not indexed.
export const metadata: Metadata = {
  ...buildMarketingMetadata({
    path: "/colleges",
    title: "Colleges",
    description: "DronaIQ is currently built for Indian K-12 schools. Higher-education support is planned separately.",
    indexable: false,
    followLinks: false,
  }),
  robots: { index: false, follow: false },
};

export default function Colleges() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16">
      <h1 className="font-display drona-navy text-3xl font-semibold">DronaIQ for colleges</h1>
      <p className="text-muted mt-3">DronaIQ today is built for Indian K-12 schools. A separate college product is planned. Tell us what you need and we will reach out when it is ready.</p>
      <a href={waLink("Hello DronaIQ, I'm from a college and would like to hear about the college product.")} className="mk-gold-btn dq-press mt-6 inline-block rounded-lg px-5 py-3 font-semibold">Tell us on WhatsApp</a>
      <p className="mt-6"><Link href="/" className="drona-navy underline">← Back to schools</Link></p>
    </main>
  );
}
