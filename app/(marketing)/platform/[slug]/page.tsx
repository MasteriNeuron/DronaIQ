import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { MODULES, STATUS_LABEL, integrationBySlug, moduleBySlug, type Status } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildFaqPageSchema, buildSoftwareApplicationSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { icon } from "@/components/marketing/icons";
import { StatusBadge } from "@/components/marketing/StatusBadge";
import { FaqList, Grid, Hero, SampleCard, Section, StatusNotice, Steps, WalkthroughCta } from "@/components/marketing/PageParts";

export const dynamicParams = false;
export const generateStaticParams = () => MODULES.map((m) => ({ slug: m.slug }));

type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const m = moduleBySlug((await params).slug);
  if (!m) return {};
  return buildMarketingMetadata({
    path: `/platform/${m.slug}`,
    title: m.name,
    description: `${m.tagline} Availability: ${STATUS_LABEL[m.status]}.`,
    image: m.category === "intelligence-governance" ? "governance" : "platform",
  });
}

const availability = (name: string, s: Status) =>
  s === "available" ? `Yes. ${name} is available to schools today.`
  : s === "addon" ? `${name} is available as an optional add-on, billed separately from the base plan.`
  : s === "in_development" ? `Not yet. ${name} is in development and has no release date we can promise.`
  : `No. ${name} is planned and has no release date.`;

export default async function ModulePage({ params }: P) {
  const m = moduleBySlug((await params).slug);
  if (!m) notFound();
  const live = m.status === "available" || m.status === "addon";
  const related = m.related.flatMap((s) => {
    const mod = moduleBySlug(s); if (mod) return [{ ...mod, href: `/platform/${mod.slug}` }];
    const int = integrationBySlug(s); return int ? [{ slug: int.slug, name: int.name, icon: int.icon, status: int.status, tagline: int.tagline, href: `/integrations/${int.slug}` }] : [];
  });
  const faqs = [m.faq, { q: `Is ${m.name} available today?`, a: availability(m.name, m.status) }, { q: "Who can see this data?", a: m.access }];
  const path = `/platform/${m.slug}`;
  const schemas: unknown[] = [
    buildBreadcrumbListSchema([
      { name: "Home", path: "/" },
      { name: "Platform", path: "/platform" },
      { name: m.name, path },
    ]),
    buildFaqPageSchema(path, faqs),
    ...(live
      ? [
          buildSoftwareApplicationSchema({
            name: `DronaIQ — ${m.name}`,
            description: m.tagline,
            path,
            featureList: m.caps.map(([title]) => title),
          }),
        ]
      : []),
  ];
  return (
    <>
      <JsonLdScript data={schemas} />
      <Hero trail={[{ label: "Platform", href: "/platform" }, { label: m.name }]} title={m.name} tagline={m.tagline} iconKey={m.icon} status={m.status}
        aside={<SampleCard title={m.name} kpis={m.sample.slice(0, 3)} status={m.status} />}
        actions={<><Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Start Free Trial<ArrowRight className="h-4 w-4" /></Link><Link href="/demo" className="dq-btn-ghost inline-flex items-center rounded-lg px-6 py-3 font-semibold">Explore Live Demo</Link></>} />
      <StatusNotice status={m.status} />
      <Section eyebrow="01 · The problem" title="Why this matters"><p className="max-w-3xl text-lg text-dq-navy/75">{m.problem}</p></Section>
      <Section tone="ivory" eyebrow="02 · How DronaIQ handles it" title={live ? "How it works in DronaIQ" : "How we intend to handle it"}><p className="max-w-3xl text-lg text-dq-navy/75">{m.how}</p></Section>
      <Section eyebrow="03 · Capabilities" title={live ? "Key capabilities" : "Intended scope"}><Grid items={m.caps} /></Section>
      <Section tone="ivory" eyebrow="04 · Workflow" title="A typical workflow">
        <Steps steps={m.workflow} />
        <p className="mt-5 text-sm text-dq-navy/65"><strong className="text-dq-navy">Used by:</strong> {m.roles.join(", ")}.</p>
      </Section>
      <Section eyebrow="05 · Security & access" title="Security and access controls">
        <ul className="grid gap-4 md:grid-cols-2">
          {[["Role-based access", m.access], ["School isolation", "Every school's data is isolated at the database level, so one school can never read another's."]].map(([t, d]) => (
            <li key={t} className="dq-glass-light rounded-2xl p-5"><h3 className="font-bold text-dq-navy">{t}</h3><p className="mt-1.5 text-sm text-dq-navy/70">{d}</p></li>
          ))}
        </ul>
      </Section>
      <Section tone="ivory" eyebrow="06 · FAQs" title="Questions about this module">
        <FaqList faqs={faqs} />
        <h3 className="mt-12 text-lg font-bold text-dq-navy">Related modules and integrations</h3>
        <ul className="mt-4 grid gap-4 sm:grid-cols-3">
          {related.map((r) => {
            const I = icon(r.icon);
            return (
              <li key={r.slug}><Link href={r.href} className="dq-glass-light dq-sheen flex h-full flex-col rounded-2xl p-5">
                <div className="flex items-start justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl bg-dq-saffron/15 text-dq-saffron-hover"><I className="h-5 w-5" /></span><StatusBadge status={r.status} /></div>
                <p className="mt-3 font-bold text-dq-navy">{r.name}</p><p className="mt-1 text-sm text-dq-navy/65">{r.tagline}</p>
              </Link></li>
            );
          })}
        </ul>
      </Section>
      <WalkthroughCta />
    </>
  );
}
