import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { notFound } from "next/navigation";
import { ArrowRight, Coins, UserCog } from "lucide-react";
import { INTEGRATIONS, INTEGRATION_FLOW, STATUS_LABEL, integrationBySlug } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { Grid, Hero, SampleCard, Section, StatusNotice, WalkthroughCta } from "@/components/marketing/PageParts";

export const dynamicParams = false;
export const generateStaticParams = () => INTEGRATIONS.map((i) => ({ slug: i.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const i = integrationBySlug((await params).slug);
  return i
    ? buildMarketingMetadata({
        path: `/integrations/${i.slug}`,
        title: `${i.name} Integration`,
        description: `${i.tagline} Availability: ${STATUS_LABEL[i.status]}.`,
        image: "platform",
      })
    : {};
}

export default async function IntegrationPage({ params }: P) {
  const i = integrationBySlug((await params).slug);
  if (!i) notFound();
  const live = i.status === "addon" || i.status === "available";
  return (
    <>
      <JsonLdScript
        data={buildBreadcrumbListSchema([
          { name: "Home", path: "/" },
          { name: "Integrations", path: "/integrations" },
          { name: i.name, path: `/integrations/${i.slug}` },
        ])}
      />
      <Hero trail={[{ label: "Integrations", href: "/integrations" }, { label: i.name }]} title={i.name} tagline={i.tagline} iconKey={i.icon} status={i.status}
        aside={live ? <SampleCard title={`${i.name} connection`} kpis={[["Linked", "Status"], ["Scoped", "Key"], ["Logged", "Events"]]} status={i.status} /> : undefined}
        actions={<Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Start Free Trial<ArrowRight className="h-4 w-4" /></Link>} />
      <StatusNotice status={i.status} />
      <Section eyebrow="01 · Overview" title="What it does"><p className="max-w-3xl text-lg text-dq-navy/75">{i.summary}</p></Section>
      {live ? <Section tone="ivory" eyebrow="02 · Capabilities" title="Capabilities"><Grid items={i.caps} /></Section> : null}
      <Section eyebrow="03 · Before you connect" title="Accounts and fees">
        <ul className="grid gap-4 md:grid-cols-2">
          <li className="dq-glass-light rounded-2xl p-5"><span className="grid h-10 w-10 place-items-center rounded-xl bg-dq-saffron/15 text-dq-saffron-hover"><UserCog className="h-5 w-5" /></span><h3 className="mt-3 font-bold text-dq-navy">External account requirement</h3><p className="mt-1 text-sm text-dq-navy/70">{i.account}</p></li>
          <li className="dq-glass-light rounded-2xl p-5"><span className="grid h-10 w-10 place-items-center rounded-xl bg-dq-saffron/15 text-dq-saffron-hover"><Coins className="h-5 w-5" /></span><h3 className="mt-3 font-bold text-dq-navy">Third-party fee disclosure</h3><p className="mt-1 text-sm text-dq-navy/70">{i.fees}</p></li>
        </ul>
      </Section>
      <Section tone="ivory" eyebrow="04 · Activation" title={live ? "From explore to activate" : "Planned activation flow"}>
        <ol className="grid gap-3 md:grid-cols-5">
          {INTEGRATION_FLOW.map((s, k) => (
            <li key={s} className="dq-glass-light rounded-2xl p-4"><span className="tabular grid h-7 w-7 place-items-center rounded-full bg-dq-navy text-xs font-bold text-white">{k + 1}</span><p className="mt-3 text-sm font-bold text-dq-navy">{s}</p><p className="mt-1 text-xs text-dq-navy/65">{live ? i.steps[k] : "Not yet available."}</p></li>
          ))}
        </ol>
      </Section>
      <WalkthroughCta />
    </>
  );
}
