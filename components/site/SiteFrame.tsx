import type { ReactNode } from "react";
import { headers } from "next/headers";
import { FileText, LogIn, MessageCircle, Phone } from "lucide-react";
import { ALL_PALETTE_SEEDS, buildPalette, designStyle } from "@/lib/site/design";
import type { LoadedSite } from "@/lib/site/load";
import { jsonLdString } from "@/lib/seo/site";
import { whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { BlockRenderer } from "./BlockRenderer";
import { SitePreview } from "./SitePreview";
import { siteHref } from "./types";
import { AiraMount } from "@/components/aira/AiraMount";
import { SectionMotion } from "@/components/site/sections/SectionMotion";

/** Bump when public/site-layouts/*.css change, so browsers fetch the new files. */
const LAYOUT_CSS_VERSION = "10";
/** Bump when public/site-sections/*.css change. */
const SECTIONS_CSS_VERSION = "1";
/** Bump when public/site-heroes/*.css change. */
const HERO_CSS_VERSION = "2";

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
  return (
    <div data-theme={site.theme} data-layout={layout.id} data-mode={palette.dark ? "dark" : "light"} data-btn={site.env.sections?.button} lang={site.env.lang} className="site-root min-h-dvh bg-bg pb-14 text-fg md:pb-0">
      {/* Two small files: what every layout shares, and this layout's own look. Hoisted into <head> by React. */}
      <link rel="stylesheet" href={`/site-layouts/base.css?v=${LAYOUT_CSS_VERSION}`} precedence="site-layout" />
      <link rel="stylesheet" href={`/site-layouts/${layout.id}.css?v=${LAYOUT_CSS_VERSION}`} precedence="site-layout" />
      {site.env.heroDesign ? <>
        <link rel="stylesheet" href={`/site-heroes/base.css?v=${HERO_CSS_VERSION}`} precedence="site-hero" />
        <link rel="stylesheet" href={`/site-heroes/${site.env.heroDesign}.css?v=${HERO_CSS_VERSION}`} precedence="site-hero" />
      </> : null}
      {site.env.sections?.nav ? <link rel="stylesheet" href={`/site-sections/nav.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-section" /> : null}
      {site.env.sections?.button ? <link rel="stylesheet" href={`/site-sections/buttons.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-section" /> : null}
      {site.env.sections?.nums || site.env.sections?.why || site.env.sections?.fac ? <link rel="stylesheet" href={`/site-sections/base.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-section" /> : null}
      {(["nums", "why", "fac"] as const).map((k) => site.env.sections?.[k] ? <link key={k} rel="stylesheet" href={`/site-sections/${k}.css?v=${SECTIONS_CSS_VERSION}`} precedence="site-section" /> : null)}
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: designCss(site) }} />
      {chrome(site.header)}
      <main id="main">{children}</main>
      {chrome(site.footer)}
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
