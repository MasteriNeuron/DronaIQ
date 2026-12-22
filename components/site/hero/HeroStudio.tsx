import Image from "next/image";
import { ArrowRight } from "lucide-react";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { safeHref } from "@/lib/security/safeHref";
import { siteImageUrl } from "@/lib/site/mediaUrl";
import { HX_STILL, sessionOf, type HxChoice } from "@/lib/site/heroes/studio";
import { siteHref, type BlockEnv } from "../types";
import { HeroSlider } from "./HeroSlider";

const altFromFile = (key: string) => key.split("/").pop()!.replace(/\.\w+$/, "").replace(/-/g, " ");
/** Demo photos, a different set of three for each layout so neighbouring designs never open on the same picture. */
const POOL = ["students-campus", "science-team", "library", "sports-triumph", "dance-function", "debate", "kids-football", "science-fair", "robotics", "art-competition", "quiz", "sports-day"];
const demoPhotos = (n: number) => [0, 1, 2, 3].map((i) => `/photos/school/${POOL[(n * 3 + i * 5) % POOL.length]}.webp`);

function Headline({ text, accent }: { text: string; accent?: string }) {
  const at = accent ? text.indexOf(accent) : -1;
  if (!accent || at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<em>{accent}</em>{text.slice(at + accent.length)}</>;
}

/**
 * One of the owner's 120 hero designs (lib/site/heroes/studio.ts, public/site-heroes/hx.css), filled with the school's own
 * words, numbers and photos. Anything the school has not filled in is left out, never shown with sample text. Colours
 * come from the page style (hxCss in SiteFrame); the slider is the shared HeroSlider.
 */
export function HeroStudio({ choice, c, env }: { choice: HxChoice; c: BlockContent<"hero">; env: BlockEnv }) {
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  const hindi = env.lang === "hi";
  const L = choice.layout;

  const own = c.slides.map((s) => ({ url: siteImageUrl(env.tenantId, s.key), alt: s.alt })).filter((s): s is { url: string; alt: string } => Boolean(s.url));
  const photos = env.demo || own.length === 0 ? demoPhotos(L.n).map((u) => ({ url: u, alt: altFromFile(u) })) : own;
  const extra = (i: number) => photos[i % photos.length]!;

  const labels = c.highlights.slice(0, 4).map((h) => t(h));
  const stats = c.stats.slice(0, 3).map((s) => ({ value: s.value, label: t(s.label) }));
  const announce = c.announcement ? t(c.announcement.label) : undefined;
  const session = sessionOf(announce);
  const full = L.mode !== "surf";

  const slides = HX_STILL.has(L.n) && !full ? photos.slice(0, 1) : photos;
  const slider = (sizes: string) => (
    <HeroSlider count={slides.length} label={hindi ? "विद्यालय की तस्वीरें" : `${env.tenantName} photos`} hindi={hindi}>
      <ul className="hd-slides">
        {slides.map((p, i) => (
          <li key={i} className="hd-slide" aria-roledescription="slide" aria-label={`${i + 1} / ${slides.length}`} data-k={i} data-pos={i > Math.floor(slides.length / 2) ? i - slides.length : i}>
            <Image src={p.url} alt={p.alt} fill sizes={sizes} priority={i === 0} fetchPriority={i === 0 ? "high" : "low"} loading={i === 0 ? undefined : "lazy"} className="hd-img" />
          </li>
        ))}
      </ul>
    </HeroSlider>
  );
  const pic = (cls: string, i: number) => (
    <div className={`hx-pic ${cls}`}><Image src={extra(i).url} alt="" fill sizes="(min-width:900px) 22vw, 45vw" loading="lazy" /></div>
  );

  return (
    <section className="hd hx" data-mode="stage" data-transition="fade" data-l={L.n} data-f={choice.finish} data-m={L.mode} data-ea={L.align}
      data-btn={choice.button} data-hl={choice.highlight} aria-labelledby="hero-h">
      {full ? <div className="hx-ph">{slider("100vw")}</div> : null}
      <div className="hx-ov" aria-hidden />
      <div className="hx-deco" aria-hidden><i /><i />{session ? <b>{session}</b> : null}{announce ? <u>{announce}</u> : null}</div>
      <div className="hx-wrap">
        <div className="hx-copy">
          {c.announcement && announce ? (
            <a className="hx-badge" href={siteHref(env, safeHref(c.announcement.href, "#admissions"))}><i className="hx-dot" /><span>{announce}</span><ArrowRight aria-hidden /></a>
          ) : null}
          <p className="hx-school"><b>{env.tenantName}</b>{c.motto ? <span>{t(c.motto)}</span> : null}</p>
          <h1 id="hero-h" className="hx-h1"><Headline text={t(c.headline)} accent={c.accent ? t(c.accent) : undefined} /></h1>
          {c.subheadline ? <p className="hx-sub">{t(c.subheadline)}</p> : null}
          {labels.length ? <ul className="hx-chips">{labels.map((l, i) => <li key={i}>{l}</li>)}</ul> : null}
          {c.ctaLabel ? (
            <div className="hx-ctas">
              <a className="hx-btn hx-pri dq-press" href={siteHref(env, safeHref(c.ctaHref, "#admissions"))}><span>{t(c.ctaLabel)}</span><ArrowRight aria-hidden /></a>
              <a className="hx-btn hx-ghost dq-press" href={siteHref(env, "/#academics")}><span>{hindi ? "शैक्षणिक देखें" : "Explore academics"}</span></a>
            </div>
          ) : null}
          {stats.length && L.n !== 18 ? <div className="hx-stats">{stats.map((s, i) => <div key={i}><b>{s.value}</b><span>{s.label}</span></div>)}</div> : null}
        </div>
        {!full ? (
          <div className="hx-vis">
            <div className="hx-pic hx-p1">{slider("(min-width:900px) 50vw, 100vw")}</div>
            {pic("hx-p2", 1)}
            {L.n === 8 && stats[2] ? <div className="hx-pic hx-p3 hx-statpic"><b>{stats[2].value}<small>{stats[2].label}</small></b></div> : pic("hx-p3", 2)}
            {L.n === 18 ? stats.slice(0, 2).map((s, i) => <div key={i} className="hx-tile"><b>{s.value}</b><span>{s.label}</span></div>) : null}
            {announce ? <div className="hx-fc hx-f1"><span>{announce}</span></div> : null}
            {labels[0] ? <div className="hx-fc hx-f2"><span>{labels[0]}</span>{labels[1] ? <small>{labels[1]}</small> : null}</div> : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
