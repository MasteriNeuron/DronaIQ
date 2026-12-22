import { createElement } from "react";
import Image from "next/image";
import Link from "@/components/marketing/MLink";
import { ArrowRight, CheckCircle2, Compass, MessageCircle } from "lucide-react";
import { PHILOSOPHY, type Editorial } from "@/lib/marketing/catalog";
import { PHILOSOPHY_EXTRA, VERSES } from "@/lib/marketing/philosophy";
import { waLink } from "@/lib/marketing/site";
import { icon } from "@/components/marketing/icons";
import { Reveal } from "@/components/marketing/Reveal";
import { QuoteCard } from "@/components/marketing/QuoteCard";
import { OrnamentDivider } from "@/components/marketing/HeritageArt";
import { Breadcrumbs, FaqList } from "@/components/marketing/PageParts";
import { Band, FactStrip, FlowSteps, NumberedSection } from "@/components/marketing/EditorialBlocks";

const delay = (i: number) => ((i % 4) + 1) as 1 | 2 | 3 | 4;

/** One chapter: text beside a picture, sides alternating down the page. Chapters without a picture use the numbered layout. */
function Chapter({ n, s, image, tone }: { n: number; s: Editorial["sections"][number]; image?: { src: string; alt: string }; tone: "white" | "ivory" }) {
  if (!image) return <NumberedSection n={n} h={s.h} p={s.p} iconKey={s.icon} bullets={s.bullets} tone={tone} />;
  const flip = n % 2 === 0;
  return (
    <section className={tone === "ivory" ? "bg-dq-ivory" : "bg-white"}>
      <div className="mx-auto grid max-w-[84rem] items-center gap-12 px-5 py-16 md:py-24 lg:grid-cols-2 lg:gap-16">
        <Reveal delay={1} className={`relative ${flip ? "lg:order-2" : ""}`}>
          <span className="dq-glow-ring absolute inset-[8%] rounded-full" aria-hidden />
          <div className="dq-visual dq-float relative aspect-[4/3]">
            <Image src={image.src} alt={image.alt} fill sizes="(min-width: 1024px) 38rem, 92vw" className="object-cover" />
          </div>
        </Reveal>
        <Reveal>
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-saffron/10 text-dq-saffron-hover">{createElement(icon(s.icon ?? "Sparkles"), { className: "h-5 w-5", "aria-hidden": true })}</span>
            <span className="dq-eyebrow text-dq-saffron-hover">Chapter {String(n).padStart(2, "0")}</span>
          </div>
          <h2 className="dq-h2 mt-4 text-dq-navy">{s.h}</h2>
          <div className="mt-5 space-y-4 text-[17px] leading-relaxed text-dq-charcoal/85">{s.p.map((t) => <p key={t}>{t}</p>)}</div>
          {s.bullets?.length ? (
            <ul className="mt-6 grid gap-3 sm:grid-cols-2">
              {s.bullets.map((b) => (
                <li key={b} className="flex gap-2.5 rounded-2xl border border-dq-line bg-white/80 p-3.5 text-[15px] text-dq-navy"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-dq-saffron" aria-hidden />{b}</li>
              ))}
            </ul>
          ) : null}
        </Reveal>
      </div>
    </section>
  );
}

/** The /philosophy pages: a verse-led hero, chapters with pictures, a timeline, values, an animated flow and the verses that guide us. */
export function PhilosophyPage({ page }: { page: Editorial }) {
  const x = PHILOSOPHY_EXTRA[page.slug];
  const verse = x ? VERSES[x.verse] : undefined;
  const others = PHILOSOPHY.filter((o) => o.slug !== page.slug);
  return (
    <>
      <section className="dq-sec-midnight relative overflow-hidden">
        <div className="dq-stars" aria-hidden />
        <Image src="/photos/mandala-gold.jpg" alt="" width={1000} height={2000} className="dq-spin-slow dq-mask-round pointer-events-none absolute -right-48 -top-40 hidden w-[44rem] opacity-[0.1] mix-blend-screen lg:block" aria-hidden />
        <div className="relative mx-auto grid max-w-[84rem] items-center gap-14 px-5 pb-20 pt-14 md:pt-20 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="dq-rise">
            <Breadcrumbs trail={[{ label: "Our Philosophy" }, { label: page.name }]} />
            {verse ? (
              <div className="mt-8">
                <p lang="sa" className="dq-sanskrit text-2xl leading-snug text-dq-gold-soft md:text-[2rem]">{verse.sa}{verse.sa2 ? <><br />{verse.sa2}</> : null}</p>
                <p className="dq-serif-i mt-3 text-lg text-white/75">{verse.translit}{verse.translit2 ? <><br />{verse.translit2}</> : null}</p>
                <p className="mt-2 text-sm text-white/60">&ldquo;{verse.en}{verse.en2 ? ` ${verse.en2}` : ""}&rdquo; <span className="whitespace-nowrap">{verse.source}</span></p>
                <OrnamentDivider className="mt-7 max-w-xs" />
              </div>
            ) : null}
            <p className="dq-eyebrow mt-8 text-dq-gold-soft">{page.eyebrow ?? "Our philosophy"}</p>
            <h1 className="dq-display mt-3 text-white">{page.name}</h1>
            <p className="dq-lead mt-5 max-w-2xl text-white/80">{page.tagline}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={page.cta.href} className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">{page.cta.label}<ArrowRight className="h-4 w-4" /></Link>
              <Link href="/company/our-approach" className="dq-btn-ghost inline-flex items-center gap-2 rounded-lg px-6 py-3 font-semibold"><Compass className="h-4 w-4" />Our approach</Link>
            </div>
          </div>
          {x ? (
            <Reveal delay={2} className="relative mx-auto w-full max-w-md">
              <span className="dq-glow-ring absolute inset-x-[-10%] inset-y-[4%] rounded-full" aria-hidden />
              <div className={`dq-photo-frame relative aspect-[4/5] ${x.hero.fit === "contain" ? "bg-gradient-to-br from-[#5B1630] to-[#1B2B6B]" : ""}`}>
                <Image src={x.hero.src} alt={x.hero.alt} fill priority sizes="(min-width: 1024px) 28rem, 85vw" className={x.hero.fit === "contain" ? "object-contain p-8" : "object-cover"} />
              </div>
            </Reveal>
          ) : null}
        </div>
        <div className="dq-tricolor" />
      </section>

      {page.facts?.length ? <FactStrip facts={page.facts} /> : null}

      {page.sections.map((s, i) => (
        <Chapter key={s.h} n={i + 1} s={s} image={x?.images?.[i]} tone={i % 2 ? "ivory" : "white"} />
      ))}

      {x?.timeline ? (
        <section className="dq-sec-midnight relative overflow-hidden">
          <div className="dq-stars" aria-hidden />
          <div className="relative mx-auto max-w-[72rem] px-5 py-20 md:py-28">
            <Reveal className="mx-auto max-w-3xl text-center">
              <p className="dq-eyebrow text-dq-gold-soft">A living tradition</p>
              <h2 className="dq-h2 mt-3">{x.timeline.title}</h2>
              <p className="dq-lead mx-auto mt-4 text-white/75">{x.timeline.intro}</p>
            </Reveal>
            <Reveal as="ol" className="dq-tl mt-16 grid gap-8 md:gap-6">
              {x.timeline.items.map((t, i) => (
                <li key={t.title} className="dq-tl-item relative">
                  <span className="dq-tl-dot absolute grid h-11 w-11 place-items-center rounded-full border-2 border-dq-saffron bg-[#0C1440] text-dq-gold-soft shadow-[0_0_0_6px_rgba(232,84,26,0.15)]">{createElement(icon(t.icon), { className: "h-5 w-5", "aria-hidden": true })}</span>
                  <Reveal delay={delay(i)} className="dq-glass-dark rounded-3xl p-6">
                    <p className="text-xs font-bold uppercase tracking-[0.16em] text-dq-saffron">{t.era}</p>
                    <h3 className="dq-h3 mt-2 text-white">{t.title}</h3>
                    <p className="mt-2 text-[15px] leading-relaxed text-white/75">{t.text}</p>
                  </Reveal>
                </li>
              ))}
            </Reveal>
            <p className="mt-10 text-center text-xs text-white/50">Ancient dates are approximate, as historians give them.</p>
          </div>
        </section>
      ) : null}

      {x?.values ? (
        <Band tone="ivory" eyebrow="From the tradition to the timetable" title={x.values.title} intro={x.values.intro}>
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {x.values.items.map((v, i) => (
              <Reveal as="li" key={v.term} delay={delay(i)} className="dq-glass-light group relative flex flex-col overflow-hidden rounded-3xl p-6">
                <span lang="sa" className="dq-sanskrit pointer-events-none absolute -right-2 -top-4 text-7xl text-dq-saffron/10 transition-colors group-hover:text-dq-saffron/20" aria-hidden>{v.sa}</span>
                <span className="relative grid h-12 w-12 place-items-center rounded-2xl bg-dq-navy text-white shadow-[0_10px_24px_-12px_rgba(27,43,107,0.7)]">{createElement(icon(v.icon), { className: "h-6 w-6", "aria-hidden": true })}</span>
                <p className="relative mt-4 flex flex-wrap items-baseline gap-x-2"><span className="text-xl font-bold text-dq-navy">{v.term}</span><span lang="sa" className="dq-sanskrit text-lg text-dq-saffron-hover">{v.sa}</span></p>
                <p className="relative text-xs font-semibold uppercase tracking-[0.14em] text-dq-charcoal/70">{v.meaning}</p>
                <p className="relative mt-3 flex-1 text-[15px] leading-relaxed text-dq-charcoal/80">{v.text}</p>
                <p className="dq-callout relative mt-4 rounded-r-2xl bg-dq-ivory py-3 pl-4 pr-3 text-sm leading-relaxed text-dq-navy"><span className="font-semibold">In DronaIQ: </span>{v.dronaiq}</p>
              </Reveal>
            ))}
          </ul>
        </Band>
      ) : null}

      {page.flow ? (
        <Band tone="white" eyebrow="In practice" title={page.flow.title} intro={page.flow.intro}>
          <FlowSteps steps={page.flow.steps} />
        </Band>
      ) : null}

      {x?.verses.length ? (
        <section className="dq-sec-midnight relative overflow-hidden">
          <div className="dq-stars" aria-hidden />
          <div className="relative mx-auto max-w-[84rem] px-5 py-20 md:py-28">
            <Reveal className="mx-auto max-w-3xl text-center">
              <p className="dq-eyebrow text-dq-gold-soft">Rooted in wisdom</p>
              <h2 className="dq-h2 mt-3">Verses that guide us</h2>
              <OrnamentDivider className="mx-auto mt-8 max-w-xs" />
            </Reveal>
            <div className="mt-14 grid gap-6 lg:grid-cols-2">
              {x.verses.map((id, i) => VERSES[id] ? <Reveal key={id} delay={delay(i)}><QuoteCard q={VERSES[id]!} tone="dark" className="h-full" /></Reveal> : null)}
            </div>
            <p className="mt-8 text-center text-sm text-white/55">Verses are shown with their traditional sources. Where a verse is a popular saying rather than from one text, we say so.</p>
          </div>
        </section>
      ) : null}

      {page.faqs?.length ? (
        <Band tone="white" eyebrow="Questions" title="Frequently asked questions"><FaqList faqs={page.faqs} /></Band>
      ) : null}

      <section className="dq-band-bg relative overflow-hidden text-white">
        <div className="relative mx-auto flex max-w-[84rem] flex-col items-start gap-6 px-5 py-14 md:flex-row md:items-center md:justify-between md:py-16">
          <div className="max-w-2xl">
            <p className="dq-eyebrow text-dq-gold-soft">Wisdom in its roots. Intelligence in its design.</p>
            <h2 className="dq-h2 mt-2">See it running for your school</h2>
            <p className="mt-2 text-white/75">Start a 14-day free trial, or ask for a walkthrough in English or Hindi.</p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Start free trial<ArrowRight className="h-4 w-4" /></Link>
            <a href={waLink(`Hello DronaIQ, I was reading "${page.name}" and would like to know more.`)} rel="noopener" className="inline-flex items-center gap-2 rounded-lg border border-white/30 px-6 py-3 font-semibold hover:bg-white/10"><MessageCircle className="h-4 w-4" />WhatsApp us</a>
          </div>
        </div>
      </section>

      <Band tone="ivory" title="More in Our Philosophy">
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {others.map((o, i) => (
            <Reveal as="li" key={o.slug} delay={delay(i)}><Link href={["", "philosophy", o.slug].join("/")} className="dq-glass-light dq-sheen group flex h-full flex-col rounded-3xl p-6">
              <span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-navy text-white">{createElement(icon(o.icon), { className: "h-5 w-5", "aria-hidden": true })}</span>
              <p className="mt-4 text-lg font-bold text-dq-navy">{o.name}</p><p className="mt-1 flex-1 text-sm leading-relaxed text-dq-navy/70">{o.tagline}</p>
              <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-saffron-hover">Read<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
            </Link></Reveal>
          ))}
          <Reveal as="li" delay={delay(others.length)}><Link href="/company/our-approach" className="dq-glass-light dq-sheen group flex h-full flex-col rounded-3xl p-6">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-navy text-white"><Compass className="h-5 w-5" aria-hidden /></span>
            <p className="mt-4 text-lg font-bold text-dq-navy">Our Approach</p><p className="mt-1 flex-1 text-sm leading-relaxed text-dq-navy/70">How we build DronaIQ, and the promises we keep to schools.</p>
            <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-dq-saffron-hover">Read<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" /></span>
          </Link></Reveal>
        </ul>
      </Band>
    </>
  );
}
