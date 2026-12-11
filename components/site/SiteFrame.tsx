import type { ReactNode } from "react";
import { headers } from "next/headers";
import { FileText, LogIn, MessageCircle, Phone } from "lucide-react";
import { ALL_PALETTE_SEEDS, buildPalette, designStyle, softBands, softTones, type AccentChoiceParsed, type Palette } from "@/lib/site/design";
import type { LoadedSite } from "@/lib/site/load";
import { jsonLdString } from "@/lib/seo/site";
import { whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { BlockRenderer } from "./BlockRenderer";
import { SitePreview } from "./SitePreview";
import { siteHref } from "./types";
import { AiraMount } from "@/components/aira/AiraMount";
import { SectionMotion } from "@/components/site/sections/SectionMotion";
import { SoftSwap } from "@/components/site/SoftSwap";
import { hxCss, parseHx } from "@/lib/site/heroes/studio";
import { ContactStudio, FooterStudio } from "@/components/site/sections/Studio";
import type { BlockContent } from "@/lib/site/blocks";
import type { SiteSections } from "@/lib/site/sections/catalog";
import { renderLook } from "@/lib/site/look/css";
import { LookMotion } from "@/components/site/look/LookMotion";

/** The section stylesheets a page needs: only those of the designs the school picked. */
function sectionCss(s: SiteSections | undefined): string[] {
  if (!s) return [];
  const out: string[] = [];
  if (s.nav) out.push("nav");
  if (s.button) out.push("buttons");
  if (s.nums || s.why || s.fac) out.push("base", ...(["nums", "why", "fac"] as const).filter((k) => s[k]));
  const studios = (["adm", "events", "clubs", "faq", "tour", "accr", "news", "contact", "foot", "desk", "acad", "notice", "admf", "facu", "gal", "topbar"] as const).filter((k) => s[k]);
  if (studios.length) out.push("studio", ...studios);
  if (s.adm || s.events || s.clubs) out.push("bento-grid");
  if (s.mv || s.achv) out.push("showcase");
  return out;
}

/** Bump when public/site-layouts/*.css change, so browsers fetch the new files. */
const LAYOUT_CSS_VERSION = "14";
/** Bump when public/site-sections/*.css change. */
const SECTIONS_CSS_VERSION = "6";
/** Bump when public/site-look/look.css changes. */
const LOOK_CSS_VERSION = "2";
/** Bump when public/site-heroes/*.css change. */
const HERO_CSS_VERSION = "3";

/**
 * The page-root variables for this school's palette and fonts, plus the swatch colours for the preview menu. A <style>
 * element with the request nonce, because the Content-Security-Policy blocks inline style attributes. Every value comes
 * from lib/site/design.ts (never from the school or the visitor), so nothing here can be injected.
 */
function designCss(site: LoadedSite): string {
  const vars = Object.entries(designStyle(site.design)).map(([k, v]) => `${k}:${v}`).join(";");
  let css = `.site-root{${vars}}`;
  if (site.previewEnabled) {
    for (const p of ALL_PALETTE_SEEDS.map(buildPalette)) css += `.sw-${p.id}{background:linear-gradient(135deg,${p.primary} 0 50%,${p.accent} 50% 100%);box-shadow:0 0 0 1px ${p.line}}`;
  }
  return css;
}

/** The soft accent colours as page-root variables (nothing when the school switched them off). */
function accentCss(p: Palette, a: AccentChoiceParsed | undefined): string {
  if (!a) return "";
  const t = softTones(p, a), [b1, b2] = softBands(p, a);
  return `.site-root{${Object.entries(t).map(([k, v]) => `--sf-${k}:${v.bg};--sf-${k}-line:${v.line};--sf-${k}-paper:${v.paper}`).join(";")};--sf-band1:${b1};--sf-band2:${b2}}`;
}

/** Four one-tap actions, mobile only. Plain links: no client JS. */
function MobileActionBar({ site }: { site: LoadedSite }) {
  const header = site.header?.content as { phone?: string; whatsappNumber?: string } | undefined;
  const tel = header?.phone ? `tel:${header.phone.replace(/[^\d+]/g, "")}` : undefined;
  const wa = whatsappLink(header?.whatsappNumber ?? site.env.whatsappNumber, `Hello ${site.env.tenantName}, I would like to know about admissions.`);
  const item = "flex flex-1 flex-col items-center justify-center gap-0.5 py-2.5 text-[11px] font-medium";
  return (
    <nav aria-label="Quick actions" className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-bg/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
      {tel ? <a href={tel} className={item}><Phone className="h-4 w-4" aria-hidden />Call</a> : null}
      {wa ? <a href={wa} rel="noopener" className={item}><MessageCircle className="h-4 w-4" aria-hidden />WhatsApp</a> : null}
      <a href={siteHref(site.env, "/#admissions")} className={`${item} bg-accent text-on-accent`}><FileText className="h-4 w-4" aria-hidden />Apply</a>
      <a href={`${SITE_URL}/login`} className={item}><LogIn className="h-4 w-4" aria-hidden />Portal Login</a>
    </nav>
  );
}

/** Round WhatsApp and call buttons, bottom right, desktop only (phones get MobileActionBar). */
function FloatingContact({ site, aira }: { site: LoadedSite; aira: boolean }) {
  const header = site.header?.content as { phone?: string; whatsappNumber?: string } | undefined;
  const tel = header?.phone ? `tel:${header.phone.replace(/[^\d+]/g, "")}` : undefined;
  const wa = whatsappLink(header?.whatsappNumber ?? site.env.whatsappNumber, `Hello ${site.env.tenantName}, I would like to know about admissions.`);
  if (!tel && !wa) return null;
  return (
    <nav aria-label="Contact the school" className={aira ? "site-float site-float--above-aira" : "site-float"}>
      {wa ? <a href={wa} rel="noopener" className="wa" aria-label="WhatsApp the school"><MessageCircle aria-hidden /></a> : null}
      {tel ? <a href={tel} className="call" aria-label="Call the school"><Phone aria-hidden /></a> : null}
    </nav>
  );
}

export async function SiteFrame({ site, children }: { site: LoadedSite; children: ReactNode }) {
  const chrome = (b: typeof site.header) => (b ? <BlockRenderer blocks={[b]} env={{ ...site.env, navPages: site.env.navPages }} /> : null);
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const { layout, palette } = site.design;
  const sec = site.env.sections;
  const studio = parseHx(site.env.heroDesign);
  const look = renderLook(sec?.look, palette);
  const accent: AccentChoiceParsed | undefined = sec?.acc === "off" ? undefined : (sec?.acc ?? { set: 0, strength: 2 });
  const acc = accent ? (accent.strength >= 4 ? "lively" : "subtle") : undefined;
  const footerContent = site.footer?.content as BlockContent<"footer"> | undefined;
  const admissionsContent = site.blocks.find((b) => b.type === "admissions")?.content as BlockContent<"admissions"> | undefined;
  return (
    <div data-theme={site.theme} data-layout={layout.id} data-mode={palette.dark ? "dark" : "light"} data-btn={site.env.sections?.button} {...look?.root} data-acc={acc} lang={site.env.lang} className="site-root min-h-dvh bg-bg pb-14 text-fg md:pb-0">
      {/* Two small files: what every layout shares, and this layout's own look. Hoisted into <head> by React. */}
      <link rel="stylesheet" href={`/site-layouts/base.css?v=${LAYOUT_CSS_VERSION}`} precedence="site-layout" />
      <link rel="stylesheet" href={`/site-layouts/${layout.id}.css?v=${LAYOUT_CSS_VERSION}`} precedence="site-layout" />
      {site.env.heroDesign ? <>
        <link rel="stylesheet" href={`/site-heroes/base.css?v=${HERO_CSS_VERSION}`} precedence="site-hero" />
        <link rel="stylesheet" href={`/site-heroes/${studio ? "hx" : site.env.heroDesign}.css?v=${HERO_CSS_VERSION}`} precedence="site-hero" />
      </> : null}
      {site.env.sections?.nav ? <link rel="stylesheet" href={`/site-sections/nav.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-section" /> : null}
      {site.env.sections?.button ? <link rel="stylesheet" href={`/site-sections/buttons.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-section" /> : null}
      {sectionCss(site.env.sections).map((f) => <link key={f} rel="stylesheet" href={`/site-sections/${f}.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-section" />)}
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: designCss(site) + accentCss(palette, accent) + (studio ? hxCss(palette, studio) : "") }} />
      {acc ? <link rel="stylesheet" href={`/site-sections/soft.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-soft" /> : null}
      {look ? <>
        <link rel="stylesheet" href={`/site-look/look.css?v=${LOOK_CSS_VERSION}`} precedence="site-look" />
        {look.css ? <style nonce={nonce} dangerouslySetInnerHTML={{ __html: look.css }} /> : null}
        {Object.keys(look.bg).length ? <div className="lk-bgl" aria-hidden {...look.bg} /> : null}
        {look.motion ? <LookMotion /> : null}
      </> : null}
      {chrome(site.header)}
      <main id="main">{children}</main>
      {sec?.contact ? <ContactStudio footer={footerContent} admissions={admissionsContent} design={sec.contact} env={site.env} /> : null}
      {sec?.foot && footerContent ? <FooterStudio footer={footerContent} header={site.env.headerContent} design={sec.foot} env={site.env} /> : chrome(site.footer)}
      <SoftSwap />
      {site.env.sections?.nums || site.env.sections?.why || site.env.sections?.fac ? <SectionMotion /> : null}
      {site.previewEnabled && <SitePreview layoutId={layout.id} paletteId={palette.id} hindi={site.env.lang === "hi"} options={site.env.query} />}
      {/* Aira, the school assistant (Scholar Pro and Enterprise, or an add-on): matches this school's palette unless the school picked a theme */}
      {site.ctx.isActive("aira_assistant") ? <AiraMount tenantId={site.env.tenantId} tenantSlug={site.ctx.tenant.slug} schoolName={site.env.tenantName} sitePaletteId={palette.id} siteDark={palette.dark} /> : null}
      <FloatingContact site={site} aira={site.ctx.isActive("aira_assistant")} />
      <MobileActionBar site={site} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(site.jsonLd) }} />
    </div>
  );
}
