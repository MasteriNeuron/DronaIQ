import Link from "next/link";
import { ArrowRight, MessageCircle } from "lucide-react";
import { COMPANY, HOME_FAQS, MODULES, PHILOSOPHY, QUOTES, RESOURCES, WEBSITES, type Editorial } from "@/lib/marketing/catalog";
import { Hero, FaqList, Section } from "@/components/marketing/PageParts";
import { InteractiveThemeStage } from "@/components/marketing/InteractiveThemeStage";
import { QuoteCard } from "@/components/marketing/QuoteCard";
import { InlineDemoForm } from "@/components/marketing/InlineDemoForm";
import { waLink } from "@/lib/marketing/site";
import { Band, FactStrip, FlowSteps, IconCards, NumberedSection } from "@/components/marketing/EditorialBlocks";

export type Kind = "websites" | "resources" | "company" | "philosophy";
export const KINDS: Record<Kind, { label: string; list: Editorial[] }> = {
  websites: { label: "Websites", list: WEBSITES }, resources: { label: "Resources", list: RESOURCES }, company: { label: "Company", list: COMPANY }, philosophy: { label: "Our Philosophy", list: PHILOSOPHY },
};
const THEMES = [["evergreen-heritage", "Evergreen Heritage"], ["royal-oxford", "Royal Ivory"], ["gurukul-terracotta", "Gurukul Amber"], ["linear-slate", "Linear Teal"], ["scholar-burgundy", "Scholar Royal"]] as const;

/** Clean editorial layout shared by /websites, /resources and /company detail pages. */
export function EditorialPage({ kind, page }: { kind: Kind; page: Editorial }) {
  const others = KINDS[kind].list.filter((x) => x.slug !== page.slug);
  const faqs = [...HOME_FAQS, ...MODULES.filter((m) => m.status === "available").map((m) => m.faq)];
  return (
    <>
      <Hero trail={[{ label: KINDS[kind].label }, { label: page.name }]} title={page.name} tagline={page.tagline} iconKey={page.icon}
        actions={<Link href={page.cta.href} className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">{page.cta.label}<ArrowRight className="h-4 w-4" /></Link>} />
      {page.facts?.length ? <FactStrip facts={page.facts} /> : null}
      {page.highlights ? (
        <Band tone="ivory" eyebrow={page.eyebrow} title={page.highlights.title} intro={page.highlights.intro}>
          <IconCards items={page.highlights.items} cols={page.highlights.items.length === 4 ? 4 : page.highlights.items.length === 2 ? 2 : 3} />
        </Band>
      ) : null}
      {page.sections.map((s, i) => (
        <NumberedSection key={s.h} n={i + 1} h={s.h} p={s.p} iconKey={s.icon} bullets={s.bullets} tone={(i + (page.highlights ? 1 : 0)) % 2 ? "ivory" : "white"} />
      ))}
      {page.flow ? (
        <Band tone="ivory" eyebrow="How it works" title={page.flow.title} intro={page.flow.intro}>
          <FlowSteps steps={page.flow.steps} />
        </Band>
      ) : null}
      {page.faqs?.length ? <Section tone="white" eyebrow="Questions" title="Frequently asked questions"><FaqList faqs={page.faqs} /></Section> : null}
      {page.embed === "themes" ? <section className="dq-band-bg text-white"><div className="mx-auto max-w-6xl px-4 py-14 md:py-20"><InteractiveThemeStage /></div></section> : null}
      {page.embed === "demos" ? (
        <Section tone="ivory" title="Open the demo in a theme">
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {THEMES.map(([id, name]) => (<li key={id}><Link href={`/demo?theme=${id}`} className="dq-glass-light dq-sheen flex items-center justify-between rounded-2xl p-5 font-bold text-dq-navy">{name}<ArrowRight className="h-4 w-4 text-dq-saffron" /></Link></li>))}
          </ul>
        </Section>
      ) : null}
      {page.embed === "tour" ? (
        <Section tone="ivory" title="Where to start">
          <ul className="grid gap-4 sm:grid-cols-3">
            {[["Browse the modules", "/platform"], ["Try the demo school", "/demo"], ["See pricing", "/pricing"]].map(([t, h]) => (<li key={t}><Link href={h as string} className="dq-glass-light dq-sheen flex items-center justify-between rounded-2xl p-5 font-bold text-dq-navy">{t}<ArrowRight className="h-4 w-4 text-dq-saffron" /></Link></li>))}
          </ul>
        </Section>
      ) : null}
      {page.embed === "quotes" ? (
        <Section tone="ivory" eyebrow="Rooted in wisdom" title="Verses that guide us">
          <div className="grid gap-6 lg:grid-cols-2">{Object.values(QUOTES).map((q) => (<QuoteCard key={q.id} q={q} />))}</div>
          <p className="mt-6 text-sm text-dq-charcoal/65">Verses are shown with their traditional attributions. Where a verse comes from a prayer or tradition rather than a single text, we say so.</p>
        </Section>
      ) : null}
      {page.embed === "faqs" ? <Section tone="ivory" title="Frequently asked questions"><FaqList faqs={faqs} /></Section> : null}
      {page.embed === "form" ? (
        <Section tone="ivory" title="Send us your details">
          <div className="grid items-start gap-8 lg:grid-cols-2">
            <InlineDemoForm />
            <a href={waLink("Hello DronaIQ, I'd like to know more.")} className="dq-glass-light dq-sheen inline-flex items-center gap-3 rounded-2xl p-5 font-bold text-dq-navy"><MessageCircle className="h-5 w-5 text-dq-saffron" />Prefer WhatsApp? Message us directly</a>
          </div>
        </Section>
      ) : null}
      <section className="dq-band-bg relative overflow-hidden text-white">
        <div className="relative mx-auto flex max-w-[84rem] flex-col items-start gap-6 px-5 py-14 md:flex-row md:items-center md:justify-between md:py-16">
          <div className="max-w-2xl">
            <p className="dq-eyebrow text-dq-gold-soft">DronaIQ</p>
            <h2 className="dq-h2 mt-2">See it running for your school</h2>
            <p className="mt-2 text-white/75">Start a 14-day free trial, or ask for a walkthrough in English or Hindi.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href={page.cta.href} className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">{page.cta.label}<ArrowRight className="h-4 w-4" /></Link>
            <a href={waLink(`Hello DronaIQ, I was reading "${page.name}" and would like to know more.`)} rel="noopener" className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-6 py-3 font-semibold hover:bg-white/10"><MessageCircle className="h-4 w-4" />WhatsApp us</a>
          </div>
        </div>
      </section>
      <Section tone="ivory" title={`More in ${KINDS[kind].label}`}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {others.map((o) => (<li key={o.slug}><Link href={kind === "resources" && o.slug === "faqs" ? "/faq" : `/${kind}/${o.slug}`} className="dq-glass-light dq-sheen flex h-full flex-col rounded-2xl p-5"><p className="font-bold text-dq-navy">{o.name}</p><p className="mt-1 text-sm text-dq-navy/65">{o.tagline}</p></Link></li>))}
        </ul>
      </Section>
    </>
  );
}
