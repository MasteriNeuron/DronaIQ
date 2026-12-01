import Link from "next/link";
import { ArrowRight, MessageCircle } from "lucide-react";
import { COMPANY, HOME_FAQS, MODULES, PHILOSOPHY, QUOTES, RESOURCES, WEBSITES, type Editorial } from "@/lib/marketing/catalog";
import { Hero, FaqList, Section } from "@/components/marketing/PageParts";
import { InteractiveThemeStage } from "@/components/marketing/InteractiveThemeStage";
import { QuoteCard } from "@/components/marketing/QuoteCard";
import { InlineDemoForm } from "@/components/marketing/InlineDemoForm";
import { waLink } from "@/lib/marketing/site";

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
      {page.sections.map((s, i) => (
        <Section key={s.h} tone={i % 2 ? "ivory" : "white"} eyebrow={`0${i + 1}`} title={s.h}>
          <div className="max-w-3xl space-y-4 text-lg text-dq-navy/75">{s.p.map((t) => (<p key={t}>{t}</p>))}</div>
        </Section>
      ))}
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
      <Section tone={page.sections.length % 2 ? "ivory" : "white"} title={`More in ${KINDS[kind].label}`}>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {others.map((o) => (<li key={o.slug}><Link href={kind === "resources" && o.slug === "faqs" ? "/faq" : `/${kind}/${o.slug}`} className="dq-glass-light dq-sheen flex h-full flex-col rounded-2xl p-5"><p className="font-bold text-dq-navy">{o.name}</p><p className="mt-1 text-sm text-dq-navy/65">{o.tagline}</p></Link></li>))}
        </ul>
      </Section>
    </>
  );
}
