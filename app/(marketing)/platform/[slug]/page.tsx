import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { notFound } from "next/navigation";
import { createElement } from "react";
import Image from "next/image";
import { ArrowRight, CircleAlert, Info, Sparkles, UserCheck } from "lucide-react";
import { MODULES, STATUS_LABEL, integrationBySlug, moduleBySlug, type Status } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildFaqPageSchema, buildSoftwareApplicationSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { icon } from "@/components/marketing/icons";
import { StatusBadge } from "@/components/marketing/StatusBadge";
import { FaqList, Hero, SampleCard, Section, StatusNotice, WalkthroughCta } from "@/components/marketing/PageParts";
import { Band, FlowSteps, IconCards } from "@/components/marketing/EditorialBlocks";
import { Reveal } from "@/components/marketing/Reveal";
import { moduleVisual } from "@/lib/marketing/visuals";

export const dynamicParams = false;

const CAP_ICONS = ["Zap", "Workflow", "ShieldCheck", "BarChart3", "BellRing", "Users"];
const FLOW_ICONS = ["ClipboardList", "Workflow", "CheckCircle2", "BarChart3", "BellRing", "Rocket"];
/** School Magazine Studio has its own showcase page at app/(marketing)/platform/school-magazine-studio. */
export const generateStaticParams = () => MODULES.filter((m) => m.slug !== "school-magazine-studio").map((m) => ({ slug: m.slug }));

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
  const visual = moduleVisual(m.slug);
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

      <section className="bg-white">
        <div className={`mx-auto grid max-w-[84rem] items-center gap-12 px-5 py-16 md:py-24 ${visual ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]" : ""}`}>
          <div className={visual ? "grid gap-5" : "grid gap-5 md:grid-cols-2"}>
            <Reveal className="rounded-3xl border border-dq-line bg-dq-ivory p-6 md:p-7">
              <p className="flex items-center gap-2.5 text-sm font-semibold uppercase tracking-[0.12em] text-dq-navy/60"><span className="grid h-9 w-9 place-items-center rounded-xl bg-white text-dq-navy shadow-sm"><CircleAlert className="h-5 w-5" aria-hidden /></span>01 · The problem</p>
              <h2 className="mt-4 text-2xl font-bold text-dq-navy">Why this matters</h2>
              <p className="mt-3 text-[17px] leading-relaxed text-dq-charcoal/80">{m.problem}</p>
            </Reveal>
            <Reveal delay={1} className="dq-callout rounded-3xl bg-white p-6 shadow-[0_24px_48px_-30px_rgba(27,43,107,0.45)] ring-1 ring-dq-line md:p-7">
              <p className="flex items-center gap-2.5 text-sm font-semibold uppercase tracking-[0.12em] text-dq-saffron-hover"><span className="grid h-9 w-9 place-items-center rounded-xl bg-dq-saffron text-white shadow-sm"><Sparkles className="h-5 w-5" aria-hidden /></span>02 · How DronaIQ handles it</p>
              <h2 className="mt-4 text-2xl font-bold text-dq-navy">{live ? "How it works in DronaIQ" : "How we intend to handle it"}</h2>
              <p className="mt-3 text-[17px] leading-relaxed text-dq-charcoal/80">{m.how}</p>
            </Reveal>
          </div>
          {visual ? (
            <Reveal delay={2} className="relative">
              <span className="dq-orb dq-orb-saffron absolute -right-10 -top-10 h-56 w-56 opacity-40" aria-hidden />
              <figure className="dq-float relative">
                <div className="dq-visual"><Image src={visual.src} alt={visual.alt} width={visual.width} height={visual.height} sizes="(min-width: 1024px) 40rem, 92vw" className="h-auto w-full" /></div>
                <figcaption className="mt-4 flex items-center justify-center gap-1.5 text-xs text-dq-charcoal/70"><Info className="h-3.5 w-3.5" aria-hidden />Illustration with sample data</figcaption>
              </figure>
            </Reveal>
          ) : null}
        </div>
      </section>

      <Band tone="ivory" eyebrow="03 · Capabilities" title={live ? "Key capabilities" : "Intended scope"} intro={live ? `What ${m.name} does for your school today.` : "What this module is designed to do once it is released."}>
        <ul className={`grid gap-5 sm:grid-cols-2 ${m.caps.length % 3 === 0 ? "lg:grid-cols-3" : "lg:grid-cols-4"}`}>
          {m.caps.map(([title, text], i) => (
            <Reveal as="li" key={title} delay={((i % 4) + 1) as 1 | 2 | 3 | 4} className="dq-glass-light group relative overflow-hidden rounded-3xl p-6">
              <span className="dq-serif pointer-events-none absolute right-5 top-3 text-6xl font-semibold text-dq-saffron/15 transition-colors group-hover:text-dq-saffron/30" aria-hidden>{String(i + 1).padStart(2, "0")}</span>
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-dq-navy text-white shadow-[0_10px_24px_-12px_rgba(27,43,107,0.7)]">{createElement(icon(CAP_ICONS[i % CAP_ICONS.length]!), { className: "h-6 w-6", "aria-hidden": true })}</span>
              <h3 className="relative mt-4 text-lg font-bold text-dq-navy">{title}</h3>
              <p className="relative mt-2 text-[15px] leading-relaxed text-dq-charcoal/80">{text}</p>
            </Reveal>
          ))}
        </ul>
      </Band>

      <Band tone="white" eyebrow="04 · Workflow" title="A typical workflow" intro="How the work moves through DronaIQ, step by step.">
        <FlowSteps steps={m.workflow.map((text, i) => ({ icon: FLOW_ICONS[i % FLOW_ICONS.length]!, title: `Step ${i + 1}`, text }))} />
        <div className="mt-12 flex flex-wrap items-center gap-2.5">
          <span className="text-sm font-semibold text-dq-navy">Used by</span>
          {m.roles.map((r) => <span key={r} className="inline-flex items-center gap-1.5 rounded-full border border-dq-line bg-dq-ivory px-3 py-1 text-sm text-dq-navy"><UserCheck className="h-3.5 w-3.5 text-dq-saffron" aria-hidden />{r}</span>)}
        </div>
      </Band>

      <Band tone="ivory" eyebrow="05 · Security and access" title="Security and access controls">
        <IconCards cols={3} items={[
          { icon: "KeyRound", title: "Role-based access", text: m.access },
          { icon: "Database", title: "School isolation", text: "Every school's data is isolated at the database level, so one school can never read another's." },
          { icon: "ShieldCheck", title: "Stored in India", text: "School records are kept in a database in Mumbai, and sensitive changes are recorded in an audit log." },
        ]} />
        <Link href="/company/security" className="mt-8 inline-flex items-center gap-1.5 font-semibold text-dq-navy underline decoration-dq-saffron decoration-2 underline-offset-4">How DronaIQ protects school data<ArrowRight className="h-4 w-4" /></Link>
      </Band>

      <Section eyebrow="06 · FAQs" title="Questions about this module">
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
