import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { ArrowRight } from "lucide-react";
import { INTEGRATIONS, INTEGRATION_FLOW, type Status } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { icon } from "@/components/marketing/icons";
import { StatusBadge } from "@/components/marketing/StatusBadge";
import { Hero, Section, WalkthroughCta } from "@/components/marketing/PageParts";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/integrations",
  title: "School Integrations — WhatsApp, UPI, TallyPrime & Biometrics",
  description: "Optional add-ons connecting DronaIQ to WhatsApp Business, TallyPrime, Razorpay & Cashfree gateways, biometric terminals, and GPS.",
  image: "platform",
});

const GROUPS: { title: string; blurb: string; statuses: Status[] }[] = [
  { title: "Available add-ons", blurb: "Optional, billed separately. Each needs your own third-party account.", statuses: ["addon", "available"] },
  { title: "Planned", blurb: "On the roadmap. No release date and not yet available.", statuses: ["planned", "in_development"] },
];

export default function IntegrationsIndex() {
  return (
    <>
      <JsonLdScript
        data={buildBreadcrumbListSchema([
          { name: "Home", path: "/" },
          { name: "Integrations", path: "/integrations" },
        ])}
      />
      <Hero trail={[{ label: "Integrations" }]} title="Integrations marketplace" tagline="Connect DronaIQ to the tools your school already uses. Every integration lists its account requirements and third-party fees up front." iconKey="Network"
        aside={<ol className="dq-glass-dark space-y-2 rounded-2xl p-5 text-sm text-white">{INTEGRATION_FLOW.map((s, k) => (<li key={s} className="flex items-center gap-3"><span className="tabular grid h-6 w-6 place-items-center rounded-full bg-dq-saffron text-xs font-bold text-dq-navy">{k + 1}</span>{s}</li>))}</ol>} />
      {GROUPS.map((g, gi) => (
        <Section key={g.title} tone={gi ? "ivory" : "white"} eyebrow={g.title} title={g.title}>
          <p className="-mt-4 mb-6 text-dq-navy/70">{g.blurb}</p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {INTEGRATIONS.filter((x) => g.statuses.includes(x.status)).map((x) => { const I = icon(x.icon); return (
              <li key={x.slug}><Link href={`/integrations/${x.slug}`} className="dq-glass-light dq-sheen group flex h-full flex-col rounded-2xl p-5"><div className="flex items-start justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-saffron/15 text-dq-saffron-hover"><I className="h-5 w-5" /></span><StatusBadge status={x.status} /></div><h3 className="mt-4 font-bold text-dq-navy">{x.name}</h3><p className="mt-1 flex-1 text-sm text-dq-navy/65">{x.tagline}</p><span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-dq-navy">Explore<ArrowRight className="h-4 w-4 text-dq-saffron" /></span></Link></li>); })}
          </ul>
        </Section>
      ))}
      <WalkthroughCta />
    </>
  );
}
