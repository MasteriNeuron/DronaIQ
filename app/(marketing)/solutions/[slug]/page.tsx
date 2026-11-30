import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { SOLUTIONS, moduleBySlug, solutionBySlug } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { icon } from "@/components/marketing/icons";
import { StatusBadge } from "@/components/marketing/StatusBadge";
import { Hero, Section, WalkthroughCta } from "@/components/marketing/PageParts";

export const dynamicParams = false;
export const generateStaticParams = () => SOLUTIONS.map((s) => ({ slug: s.slug }));
type P = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const s = solutionBySlug((await params).slug);
  return s
    ? buildMarketingMetadata({
        path: `/solutions/${s.slug}`,
        title: `DronaIQ for ${s.name}`,
        description: `${s.tagline} Role-tailored workspace for ${s.name.toLowerCase()} in Indian K-12 schools.`,
        image: "platform",
      })
    : {};
}

export default async function SolutionPage({ params }: P) {
  const s = solutionBySlug((await params).slug);
  if (!s) notFound();
  const mods = s.modules.map((x) => moduleBySlug(x)).filter((x): x is NonNullable<typeof x> => Boolean(x));
  return (
    <>
      <JsonLdScript
        data={buildBreadcrumbListSchema([
          { name: "Home", path: "/" },
          { name: `DronaIQ for ${s.name}`, path: `/solutions/${s.slug}` },
        ])}
      />
      <Hero trail={[{ label: "Solutions" }, { label: s.name }]} title={`DronaIQ for ${s.name}`} tagline={s.tagline} iconKey={s.icon}
        actions={<><Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Start Free Trial<ArrowRight className="h-4 w-4" /></Link><Link href="/demo" className="dq-btn-ghost inline-flex items-center rounded-lg px-6 py-3 font-semibold">Explore Live Demo</Link></>} />
      <Section eyebrow="01 · Value" title="What DronaIQ does for you"><p className="max-w-3xl text-lg text-dq-navy/75">{s.value}</p></Section>
      <Section tone="ivory" eyebrow="02 · Highlights" title="What you get">
        <ul className="grid gap-4 md:grid-cols-3">
          {s.highlights.map(([ic, t, d]) => { const I = icon(ic); return (<li key={t} className="dq-glass-light dq-sheen rounded-2xl p-5"><span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-saffron/15 text-dq-saffron-hover"><I className="h-5 w-5" /></span><h3 className="mt-3 font-bold text-dq-navy">{t}</h3><p className="mt-1 text-sm text-dq-navy/70">{d}</p></li>); })}
        </ul>
      </Section>
      <Section eyebrow="03 · Daily workflow" title="How the work flows">
        <ol className="grid gap-4 md:grid-cols-4">{s.day.map(([when, what], i) => (<li key={when} className="dq-glass-light rounded-2xl p-5"><p className="tabular text-xs font-semibold uppercase tracking-[0.14em] text-dq-saffron-hover">{i + 1} · {when}</p><p className="mt-2 text-sm text-dq-navy">{what}</p></li>))}</ol>
      </Section>
      <Section tone="ivory" eyebrow="04 · Relevant modules" title="Modules for this role">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {mods.map((m) => { const I = icon(m.icon); return (
            <li key={m.slug}><Link href={`/platform/${m.slug}`} className="dq-glass-light dq-sheen flex h-full flex-col rounded-2xl p-5"><div className="flex items-start justify-between"><span className="grid h-10 w-10 place-items-center rounded-xl bg-dq-saffron/15 text-dq-saffron-hover"><I className="h-5 w-5" /></span><StatusBadge status={m.status} /></div><p className="mt-3 font-bold text-dq-navy">{m.name}</p><p className="mt-1 text-sm text-dq-navy/65">{m.tagline}</p></Link></li>); })}
        </ul>
      </Section>
      <WalkthroughCta />
    </>
  );
}
