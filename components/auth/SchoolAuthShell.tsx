import type { ReactNode } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { requireSiteContext, siteMount } from "@/lib/site/context";
import { designStyle, resolveDesign } from "@/lib/site/design";
import { allowedLooks, hasPremiumLooks } from "@/lib/site/premium";
import { SITE_URL } from "@/lib/marketing/site";
import { publicMediaUrl } from "@/lib/site/mediaUrl";
import raw from "./school-auth.module.css";

const s = raw as Record<string, string>;

/** Up to two initials from the school's name, skipping small words ("St. Mary's School of Arts" → "SM"). */
export function schoolInitials(name: string): string {
  const skip = new Set(["the", "of", "and", "for", "school", "vidyalaya", "public", "&"]);
  const words = name.replace(/[^\p{L}\p{N}\s&]/gu, " ").split(/\s+/).filter(Boolean);
  const main = words.filter((w) => !skip.has(w.toLowerCase()));
  return (main.length ? main : words).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "S";
}

/**
 * The frame of a school's own sign-in pages: its name, initials and colours, and nothing that names the platform.
 * These pages always live on the platform host (/s/<slug>/...), where the portal's session cookie is kept; on the
 * school's own domain they send the visitor there.
 */
export async function loadSchoolAuth(tenantSlug: string, page: "login" | "forgot-password" | "reset-password", query = "") {
  const site = await requireSiteContext(tenantSlug);
  if (!(await siteMount(tenantSlug))) redirect(`${SITE_URL}/s/${site.tenant.slug}/${page}${query}`);
  return schoolLook(site);
}

/** The school's colours for these pages (any host: used by the student details form too). */
export function schoolLook(site: Awaited<ReturnType<typeof requireSiteContext>>) {
  if (site.tenant.status === "suspended") notFound();
  const brand = site.tenant.brandConfig as { design?: { layout?: string; palette?: string } };
  const design = resolveDesign(allowedLooks(brand.design, hasPremiumLooks(site.tenant.plan, site.tenant.status)), site.tenant.themeId);
  const vars = Object.entries(designStyle(design)).map(([k, v]) => `${k}:${v}`).join(";");
  const logo = (site.tenant.brandConfig as { logo?: unknown }).logo;
  return { site, base: `/s/${site.tenant.slug}`, css: `.${s.page}{${vars}}`, logoUrl: typeof logo === "string" ? publicMediaUrl(site.tenant.id, logo) : null };
}

const PROMISES = ["Attendance, homework and results", "Fees and receipts", "Notices and messages from the school"] as const;

/**
 * Laid out like the platform's own sign-in: on wide screens a panel in the school's colours with its logo, and a light
 * card with large rounded fields and a large button. Every colour comes from the school's palette.
 */
export async function SchoolAuthShell({ css, name, place, title, lead, children, foot, wide, logoUrl }: {
  css: string; name: string; place?: string | null; title: string; lead: string; children: ReactNode; foot?: ReactNode; wide?: boolean;
  /** the school's own logo (Website content → School logo); initials when there is none */ logoUrl?: string | null;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const badge = logoUrl
    // eslint-disable-next-line @next/next/no-img-element -- the school's own logo from its public storage (any size); next/image would need every school's host configured
    ? <img src={logoUrl} alt="" className={s.logoImg} />
    : <span className={s.initials}>{schoolInitials(name)}</span>;
  return (
    <div className={s.page}>
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: css }} />
      <span className={`${s.blob} ${s.blob1}`} aria-hidden />
      <span className={`${s.blob} ${s.blob2}`} aria-hidden />
      <span className={`${s.blob} ${s.blob3}`} aria-hidden />
      <span className={s.grain} aria-hidden />
      <div className={wide ? `${s.layout} ${s.single}` : s.layout}>
        {wide ? null : (
          <aside className={s.panel}>
            <div className={s.panelBrand}><span className={s.panelLogo}>{badge}</span><span><span className={s.panelName}>{name}</span>{place ? <span className={s.panelPlace}>{place}</span> : null}</span></div>
            <p className={s.panelLead}>One sign-in for everything at {name}.</p>
            <ul className={s.panelList}>{PROMISES.map((p) => <li key={p}><span aria-hidden className={s.tick}>✓</span>{p}</li>)}</ul>
          </aside>
        )}
        <main id="main" className={wide ? `${s.cardWrap} ${s.wide}` : s.cardWrap}>
          <div className={s.frame}>
            <div className={s.card}>
              <div className={s.crest}>
                <span className={s.logoTile}>{badge}</span>
                <div className={s.crestText}><h1 className={s.title}>{title}</h1><p className={s.school}>{name}{place ? ` · ${place}` : ""}</p></div>
              </div>
              <div className={s.rule} aria-hidden />
              <p className={s.lead}>{lead}</p>
              {children}
              {foot ? <div className={s.foot}>{foot}</div> : null}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
