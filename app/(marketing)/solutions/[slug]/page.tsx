import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { notFound } from "next/navigation";
import Image from "next/image";
import { ArrowRight, Info } from "lucide-react";
import { SOLUTIONS, moduleBySlug, solutionBySlug } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { icon } from "@/components/marketing/icons";
import { StatusBadge } from "@/components/marketing/StatusBadge";
import { Hero, WalkthroughCta } from "@/components/marketing/PageParts";
import { Band, FlowSteps, IconCards } from "@/components/marketing/EditorialBlocks";
import { Reveal } from "@/components/marketing/Reveal";
import { solutionVisual } from "@/lib/marketing/visuals";

export const dynamicParams = false;
export const generateStaticParams = () => SOLUTIONS.map((s) => ({ slug: s.slug }));
type P = { params: Promise<{ slug: string }> };
const DAY_ICONS = ["Sunrise", "Users", "ClipboardCheck", "BarChart3", "BellRing"];
/** the first sentence of the value line, set large; the rest as a quieter paragraph */
const splitLead = (text: string): [string, string] => { const i = text.search(/[.!?](\s|$)/); return i > 0 && i < text.length - 1 ? [text.slice(0, i + 1), text.slice(i + 2)] : [text, ""]; };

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
  const visual = solutionVisual(s.slug);
  const [lead, rest] = splitLead(s.value);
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
      <section className="bg-white">
        <div className={`mx-auto grid max-w-[84rem] items-center gap-12 px-5 py-16 md:py-24 ${visual ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" : ""}`}>
          <Reveal>
            <p className="dq-eyebrow text-dq-saffron-hover">01 · What DronaIQ does for you</p>
            <p className={`dq-serif mt-5 leading-snug text-dq-navy ${lead.length > 160 ? "text-2xl md:text-[1.95rem]" : "text-3xl md:text-[2.4rem]"}`}>{lead}</p>
            {rest ? <p className="dq-callout mt-6 pl-5 text-[17px] leading-relaxed text-dq-charcoal/80">{rest}</p> : null}
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Try it free for 14 days<ArrowRight className="h-4 w-4" /></Link>
              <Link href="/pricing" className="dq-btn-outline inline-flex items-center rounded-lg px-6 py-3 font-semibold">See plans</Link>
            </div>
          </Reveal>
          {visual ? (
            <Reveal delay={2} className="relative">
              <span className="dq-orb dq-orb-saffron absolute -left-10 -top-10 h-56 w-56 opacity-40" aria-hidden />
              <figure className="dq-float relative mx-auto max-w-xl">
                <div className="dq-visual"><Image src={visual.src} alt={visual.alt} width={visual.width} height={visual.height} sizes="(min-width: 1024px) 36rem, 92vw" className="h-auto w-full" /></div>
                <figcaption className="mt-4 flex items-center justify-center gap-1.5 text-xs text-dq-charcoal/70"><Info className="h-3.5 w-3.5" aria-hidden />Illustration with sample data</figcaption>
              </figure>
            </Reveal>
          ) : null}
        </div>
      </section>

      <Band tone="ivory" eyebrow="02 · Highlights" title="What you get" intro={`The parts of DronaIQ built around ${s.name.toLowerCase()}.`}>
        <IconCards cols={3} items={s.highlights.map(([ic, title, text]) => ({ icon: ic, title, text }))} />
      </Band>

      <Band tone="white" eyebrow="03 · Daily workflow" title="How the work flows" intro="A normal day with DronaIQ, from the first hour to the end of the week.">
        <FlowSteps steps={s.day.map(([when, what], i) => ({ icon: DAY_ICONS[i % DAY_ICONS.length]!, title: when, text: what }))} />
      </Band>

      <Band tone="ivory" eyebrow="04 · Relevant modules" title="Modules for this role">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {mods.map((m, i) => { const I = icon(m.icon); return (
            <Reveal as="li" key={m.slug} delay={((i % 4) + 1) as 1 | 2 | 3 | 4}><Link href={`/platform/${m.slug}`} className="dq-glass-light dq-sheen group flex h-full flex-col rounded-3xl p-6"><div className="flex items-start justify-between"><span className="grid h-12 w-12 place-items-center rounded-2xl bg-dq-navy text-white"><I className="h-6 w-6" /></span><StatusBadge status={m.status} /></div><p className="mt-4 text-lg font-bold text-dq-navy">{m.name}</p><p className="mt-1.5 flex-1 text-sm leading-relaxed text-dq-navy/70">{m.tagline}</p><span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-saffron-hover">How it works<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span></Link></Reveal>); })}
        </ul>
      </Band>
      <WalkthroughCta />
    </>
  );
}
