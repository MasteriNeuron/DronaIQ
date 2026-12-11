import Image from "next/image";
import { ArrowRight, Check } from "lucide-react";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { safeHref } from "@/lib/security/safeHref";
import { siteImageUrl } from "@/lib/site/mediaUrl";
import type { HeroDesign as Design } from "@/lib/site/heroes/catalog";
import { iconFor } from "../icons";
import { siteHref, type BlockEnv } from "../types";
import { HeroSlider } from "./HeroSlider";

const altFromFile = (key: string) => key.split("/").pop()!.replace(/\.\w+$/, "").replace(/-/g, " ");

/** The headline with the school's chosen phrase picked out in the accent colour (first match only, case-sensitive). */
function Headline({ text, accent }: { text: string; accent?: string }) {
  const at = accent ? text.indexOf(accent) : -1;
  if (!accent || at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<em className="hd-accent">{accent}</em>{text.slice(at + accent.length)}</>;
}

/**
 * Any hero design from lib/site/heroes/catalog.ts, filled with the school's own words and photos. One structure for every design;
 * public/site-heroes/<id>.css decides the composition. The demo school shows each design's own sample photos so no two designs
 * open on the same picture; a real school always shows the photos it uploaded.
 */
export function HeroDesign({ design, c, env }: { design: Design; c: BlockContent<"hero">; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  const hindi = env.lang === "hi";

  const own = c.slides.map((s) => ({ url: siteImageUrl(env.tenantId, s.key), alt: s.alt, caption: s.caption ? tr(s.caption, env.lang) : undefined })).filter((s): s is { url: string; alt: string; caption: string | undefined } => Boolean(s.url));
  let photos = env.demo || own.length === 0 ? design.samples.map((k) => ({ url: k, alt: altFromFile(k), caption: altFromFile(k).replace(/^\w/, (m) => m.toUpperCase()) })) : own;
  // Tile designs need enough photos to fill their tiles: repeat the school's photos rather than leave a hole.
  const need = design.mode === "stage" ? 1 : (design.visible ?? 3);
  while (photos.length < need && photos.length > 0) photos = [...photos, ...photos].slice(0, need);

  const big = design.mode === "stage";
  const sizes = design.mode === "stage" ? "(min-width:768px) 70vw, 100vw" : design.mode === "deck" ? "(min-width:768px) 32vw, 70vw" : "(min-width:768px) 28vw, 50vw";
  const cta = c.ctaLabel ? (
    <div className="hd-ctas">
      <a href={siteHref(env, safeHref(c.ctaHref, "#admissions"))} className="site-btn hd-btn dq-press">{t(c.ctaLabel)}<ArrowRight aria-hidden /></a>
      <a href={siteHref(env, "/#academics")} className="site-btn-ghost hd-btn-ghost dq-press">{hindi ? "शैक्षणिक देखें" : "Explore academics"}</a>
    </div>
  ) : null;
  const labels = c.highlights.slice(0, 4).map((h) => t(h));

  return (
    <section className={`hd hd-${design.id}`} data-tone={design.tone} data-mode={design.mode} data-transition={design.transition} aria-labelledby="hero-h">
      <span className="hd-backdrop" aria-hidden />
      <div className="hd-inner">
        <div className="hd-copy">
          {c.announcement ? (
            <a href={siteHref(env, safeHref(c.announcement.href, "#admissions"))} className="hd-announce"><span aria-hidden className="hd-announce-dot" />{t(c.announcement.label)}<ArrowRight aria-hidden /></a>
          ) : null}
          <p className="hd-eyebrow"><span>{env.tenantName}</span>{c.motto ? <small>{t(c.motto)}</small> : null}</p>
          <span className="hd-emblem" aria-hidden />
          <h1 id="hero-h" className="hd-title"><Headline text={t(c.headline)} accent={c.accent ? t(c.accent) : undefined} /></h1>
          <span className="hd-rule" aria-hidden />
          {c.subheadline ? <p className="hd-sub">{t(c.subheadline)}</p> : null}
          {design.extras.includes("chips") && labels.length ? <p className="hd-chips">{labels.map((l, i) => <span key={i}>{l}</span>)}</p> : null}
          {design.extras.includes("list") && labels.length ? <ul className="hd-list">{labels.map((l, i) => <li key={i}><Check aria-hidden />{l}</li>)}</ul> : null}
          {design.extras.includes("cards") && labels.length ? (
            <ul className="hd-cards">{labels.map((l, i) => { const Icon = iconFor(l); return <li key={i}><Icon aria-hidden /><span>{l}</span></li>; })}</ul>
          ) : null}
          {design.extras.includes("tabs") && labels.length ? (
            <div className="hd-tabs" role="group" aria-label={hindi ? "श्रेणी चुनें" : "Choose a part of school life"}>
              {labels.slice(0, photos.length).map((l, i) => { const Icon = iconFor(l); return <button key={i} type="button" className="hd-tab" data-hd-go={i} aria-pressed={i === 0}><Icon aria-hidden /><span>{l}</span></button>; })}
            </div>
          ) : null}
          {cta}
          {design.extras.includes("stats") && c.stats.length ? (
            <dl className="hd-stats">{c.stats.slice(0, 4).map((s, i) => <div key={i}><dt>{t(s.label)}</dt><dd>{s.value}</dd></div>)}</dl>
          ) : null}
        </div>

        <HeroSlider count={photos.length} label={hindi ? "विद्यालय की तस्वीरें" : `${env.tenantName} photos`} hindi={hindi}>
          <span className="hd-frame" aria-hidden />
          <ul className="hd-slides">
            {photos.map((p, i) => (
              <li key={i} className="hd-slide" aria-roledescription="slide" aria-label={`${i + 1} / ${photos.length}`} data-k={i} data-pos={i > Math.floor(photos.length / 2) ? i - photos.length : i}>
                <Image src={p.url} alt={p.alt} fill sizes={sizes} priority={i === 0} fetchPriority={i === 0 ? "high" : "low"} loading={i === 0 || !big ? undefined : "lazy"} className="hd-img" />
                {p.caption ? <span className="hd-cap">{p.caption}</span> : null}
              </li>
            ))}
          </ul>
          {design.extras.includes("orbit") && labels.length ? (
            <ul className="hd-orbit">{labels.map((l, i) => { const Icon = iconFor(l); return <li key={i} data-i={i}><Icon aria-hidden /><span>{l}</span></li>; })}</ul>
          ) : null}
        </HeroSlider>
      </div>

      {design.extras.includes("icons") && labels.length ? (
        <ul className="hd-icons">{labels.map((l, i) => { const Icon = iconFor(l); return <li key={i}><Icon aria-hidden /><span>{l}</span></li>; })}</ul>
      ) : null}
    </section>
  );
}
