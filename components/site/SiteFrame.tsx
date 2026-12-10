import type { ReactNode } from "react";
import { headers } from "next/headers";
import { FileText, LogIn, MessageCircle, Palette, Phone } from "lucide-react";
import { LAYOUTS, designStyle, palettesFor } from "@/lib/site/design";
import type { LoadedSite } from "@/lib/site/load";
import { jsonLdString } from "@/lib/seo/site";
import { whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { BlockRenderer } from "./BlockRenderer";
import { siteHref } from "./types";

/** Bump when public/site-layouts/*.css change, so browsers fetch the new files. */
const LAYOUT_CSS_VERSION = "2";

/**
 * The page-root variables for this school's palette and fonts, plus the swatch colours for the preview menu. A <style>
 * element with the request nonce, because the Content-Security-Policy blocks inline style attributes. Every value comes
 * from lib/site/design.ts (never from the school or the visitor), so nothing here can be injected.
 */
function designCss(site: LoadedSite): string {
  const vars = Object.entries(designStyle(site.design)).map(([k, v]) => `${k}:${v}`).join(";");
  let css = `.site-root{${vars}}`;
  if (site.previewEnabled) {
    for (const p of palettesFor(site.design.layout.id)) css += `.sw-${p.id}{background:linear-gradient(135deg,${p.primary} 0 50%,${p.accent} 50% 100%);box-shadow:0 0 0 1px ${p.line}}`;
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
function FloatingContact({ site }: { site: LoadedSite }) {
  const header = site.header?.content as { phone?: string; whatsappNumber?: string } | undefined;
  const tel = header?.phone ? `tel:${header.phone.replace(/[^\d+]/g, "")}` : undefined;
  const wa = whatsappLink(header?.whatsappNumber ?? site.env.whatsappNumber, `Hello ${site.env.tenantName}, I would like to know about admissions.`);
  if (!tel && !wa) return null;
  return (
    <nav aria-label="Contact the school" className="site-float">
      {wa ? <a href={wa} rel="noopener" className="wa" aria-label="WhatsApp the school"><MessageCircle aria-hidden /></a> : null}
      {tel ? <a href={tel} className="call" aria-label="Call the school"><Phone aria-hidden /></a> : null}
    </nav>
  );
}

export async function SiteFrame({ site, children }: { site: LoadedSite; children: ReactNode }) {
  const chrome = (b: typeof site.header) => (b ? <BlockRenderer blocks={[b]} env={{ ...site.env, navPages: site.env.navPages }} /> : null);
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const { layout, palette } = site.design;
  const keep = (extra: Record<string, string>) => {
    const q = new URLSearchParams();
    if (site.env.lang === "hi") q.set("lang", "hi");
    for (const [k, v] of Object.entries(extra)) q.set(k, v);
    return `?${q.toString()}`;
  };
  return (
    <div data-theme={site.theme} data-layout={layout.id} data-mode={palette.dark ? "dark" : "light"} lang={site.env.lang} className="site-root min-h-dvh bg-bg pb-14 text-fg md:pb-0">
      {/* Two small files: what every layout shares, and this layout's own look. Hoisted into <head> by React. */}
      <link rel="stylesheet" href={`/site-layouts/base.css?v=${LAYOUT_CSS_VERSION}`} precedence="site-layout" />
      <link rel="stylesheet" href={`/site-layouts/${layout.id}.css?v=${LAYOUT_CSS_VERSION}`} precedence="site-layout" />
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: designCss(site) }} />
      {chrome(site.header)}
      <main id="main">{children}</main>
      {chrome(site.footer)}
      {site.previewEnabled && (
        <nav aria-label="Theme preview" className="fixed bottom-16 right-3 z-50 md:bottom-5 md:left-5 md:right-auto">
          <details className="site-preview group rounded-2xl border border-line bg-bg shadow-lg">
            <summary className="dq-press flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-2 text-sm font-semibold text-primary"><Palette className="h-4 w-4 text-accent" />{layout.name} · {palette.name}</summary>
            <div className="max-h-[70vh] w-72 overflow-y-auto border-t border-line p-3">
              <p className="text-xs font-semibold text-muted">Colours for {layout.name}</p>
              <ul className="mt-2 grid grid-cols-5 gap-2">
                {palettesFor(layout.id).map((p) => (
                  <li key={p.id}><a href={keep({ layout: layout.id, palette: p.id })} title={p.name} aria-label={p.name} aria-current={p.id === palette.id || undefined}
                    className={`sw-${p.id} block h-9 w-9 rounded-full ${p.id === palette.id ? "ring-2 ring-accent ring-offset-2" : ""}`} /></li>
                ))}
              </ul>
              <p className="mt-4 text-xs font-semibold text-muted">Layouts</p>
              <ul className="mt-2 space-y-1">
                {LAYOUTS.map((l) => (
                  <li key={l.id}><a href={keep({ layout: l.id })} aria-current={l.id === layout.id || undefined}
                    className={`dq-press block rounded-lg px-3 py-1.5 text-sm ${l.id === layout.id ? "bg-primary text-on-primary" : "hover:bg-surface"}`}>{l.name}</a></li>
                ))}
              </ul>
            </div>
          </details>
        </nav>
      )}
      <FloatingContact site={site} />
      <MobileActionBar site={site} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(site.jsonLd) }} />
    </div>
  );
}
