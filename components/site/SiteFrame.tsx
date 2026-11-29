import type { ReactNode } from "react";
import { FileText, LogIn, MessageCircle, Palette, Phone } from "lucide-react";
import type { LoadedSite } from "@/lib/site/load";
import { jsonLdString } from "@/lib/seo/site";
import { THEMES } from "@/lib/site/context";
import { whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { BlockRenderer } from "./BlockRenderer";
import { siteHref } from "./types";

const THEME_LABEL: Record<(typeof THEMES)[number], string> = {
  "evergreen-heritage": "Evergreen Heritage", "royal-oxford": "Royal Ivory", "gurukul-terracotta": "Gurukul Amber",
  "linear-slate": "Linear Teal", "scholar-burgundy": "Scholar Royal",
};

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

export function SiteFrame({ site, children }: { site: LoadedSite; children: ReactNode }) {
  const chrome = (b: typeof site.header) => (b ? <BlockRenderer blocks={[b]} env={{ ...site.env, navPages: site.env.navPages }} /> : null);
  return (
    <div data-theme={site.theme} lang={site.env.lang} className="min-h-dvh bg-bg pb-14 text-fg md:pb-0">
      {chrome(site.header)}
      <main id="main">{children}</main>
      {chrome(site.footer)}
      {site.previewEnabled && (
        <nav aria-label="Theme preview" className="fixed bottom-16 right-3 z-50 md:bottom-5 md:right-5">
          <details className="group rounded-2xl border border-line bg-bg shadow-lg">
            <summary className="dq-press flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-2 text-sm font-semibold text-primary"><Palette className="h-4 w-4 text-accent" />{THEME_LABEL[site.theme as (typeof THEMES)[number]] ?? site.theme}</summary>
            <ul className="space-y-1 border-t border-line p-2">
              {THEMES.map((t) => (
                <li key={t}>
                  <a href={`?theme=${t}${site.env.lang === "hi" ? "&lang=hi" : ""}`} aria-current={site.theme === t || undefined}
                     className={`dq-press block rounded-lg px-3 py-1.5 text-sm ${site.theme === t ? "bg-primary text-on-primary" : "hover:bg-surface"}`}>{THEME_LABEL[t]}</a>
                </li>
              ))}
            </ul>
          </details>
        </nav>
      )}
      <MobileActionBar site={site} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(site.jsonLd) }} />
    </div>
  );
}
