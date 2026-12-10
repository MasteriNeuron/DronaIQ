import Image from "next/image";
import { ArrowRight, BellRing, GraduationCap, Sparkles } from "lucide-react";
import { SiteCounter } from "../SiteCounter";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { safeHref } from "@/lib/security/safeHref";
import { publicMediaUrl } from "@/lib/site/mediaUrl";
import { siteHref, type BlockEnv } from "../types";

/** Server-rendered. LCP element is either a priority <Image> (AVIF/WebP via next/image) or pure HTML/SVG. */
export function HeroBlock({ c, variant, env }: { c: BlockContent<"hero">; variant: string | null; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  const img = publicMediaUrl(env.tenantId, c.imageKey);
  const chosen = env.layoutHero ?? variant;
  const v = chosen === "full-bleed" || chosen === "stat-card" ? chosen : "split";
  const cta = c.ctaLabel && (
    <div className="flex flex-wrap gap-3">
      <a href={siteHref(env, safeHref(c.ctaHref, "#admissions"))} className="site-btn dq-press">{t(c.ctaLabel)}<ArrowRight className="h-4 w-4" /></a>
      <a href={siteHref(env, "/#academics")} className="site-btn-ghost dq-press">{env.lang === "hi" ? "शैक्षणिक देखें" : "Explore academics"}</a>
    </div>
  );
  const trust = c.stats.length > 0 && v !== "stat-card" && (
    <div className="border-y border-line bg-surface">
      <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-x-6 gap-y-4 px-4 py-5 md:grid-cols-4" aria-label="School at a glance">
        {c.stats.map((s, i) => (
          <div key={i} className="flex flex-col-reverse text-center"><dt className="mt-0.5 text-xs text-muted md:text-sm">{t(s.label)}</dt><dd className="font-display text-3xl text-primary md:text-4xl"><SiteCounter value={s.value} /></dd></div>
        ))}
      </dl>
    </div>
  );
  const highlights = c.highlights.length > 0 && (
    <ul className="mt-6 flex flex-wrap gap-2 text-sm">{c.highlights.map((h, i) => <li key={i} className="rounded-full border border-line bg-surface px-3 py-1">{t(h)}</li>)}</ul>
  );
  const heading = (
    <>
      <p className="site-eyebrow mb-4"><GraduationCap className="h-4 w-4" />{env.tenantName}</p>
      <h1 className="text-4xl font-semibold leading-[1.1] text-balance text-primary md:text-6xl">{t(c.headline)}</h1>
      {c.subheadline && <p className="mt-4 max-w-prose text-lg text-muted">{t(c.subheadline)}</p>}
      <div className="mt-6">{cta}</div>
      {highlights}
    </>
  );
  const chipA = c.highlights[0] ? t(c.highlights[0]) : env.lang === "hi" ? "प्रवेश प्रारंभ" : "Admissions open";
  const chipB = c.stats[0] ? `${c.stats[0].value} ${t(c.stats[0].label)}` : "CBSE";
  const pattern = (
    <div className="site-art h-full w-full" role="img" aria-label={c.imageAlt || "School artwork"} />
  );

  if (v === "full-bleed") {
    return (<>
      <section className="relative isolate overflow-hidden bg-primary text-on-primary" aria-labelledby="hero-h">
        {img ? <Image src={img} alt={c.imageAlt} fill priority sizes="100vw" className="-z-10 object-cover opacity-45" /> : <div className="absolute inset-0 -z-10 opacity-40">{pattern}</div>}
        <div className="mx-auto max-w-6xl px-4 py-24 md:py-32 [&_p]:text-on-primary/80"><div id="hero-h">{heading}</div></div>
      </section>
      {trust}
    </>);
  }
  if (v === "stat-card") {
    return (
      <section className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-[1.2fr_1fr] md:py-24" aria-labelledby="hero-h">
        <div id="hero-h">{heading}</div>
        <div className="surface-paper self-center p-6">
          <dl className="grid grid-cols-2 gap-6">
            {c.stats.map((s, i) => (
              <div key={i}><dt className="text-sm text-muted">{t(s.label)}</dt><dd className="font-display text-4xl text-primary"><SiteCounter value={s.value} /></dd></div>
            ))}
          </dl>
        </div>
      </section>
    );
  }
  return (<>
    <section className="site-hero-bg relative overflow-hidden" aria-labelledby="hero-h">
      <span className="site-orb -right-24 top-0 h-96 w-96" aria-hidden />
      <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 md:grid-cols-[1.05fr_0.95fr] md:py-24">
        <div id="hero-h">{heading}</div>
        <div className="relative mx-auto w-full max-w-md">
          <div className="aspect-[4/5] overflow-hidden rounded-[1.75rem]">
            {img ? <Image src={img} alt={c.imageAlt} width={800} height={1000} priority sizes="(min-width:768px) 40vw, 100vw" className="h-full w-full object-cover" /> : pattern}
          </div>
          <span className="site-chip -left-4 top-10"><BellRing className="h-3.5 w-3.5 text-accent" />{chipA}</span>
          <span className="site-chip site-chip-b -right-3 bottom-12"><Sparkles className="h-3.5 w-3.5 text-accent" />{chipB}</span>
        </div>
      </div>
    </section>
    {trust}
  </>);
}
