import type { ReactNode } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { requireSiteContext, siteMount } from "@/lib/site/context";
import { designStyle, resolveDesign } from "@/lib/site/design";
import { allowedLooks, hasPremiumLooks } from "@/lib/site/premium";
import { SITE_URL } from "@/lib/marketing/site";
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
  return { site, base: `/s/${site.tenant.slug}`, css: `.${s.page}{${vars}}` };
}

export async function SchoolAuthShell({ css, name, place, title, lead, children, foot, wide }: {
  css: string; name: string; place?: string | null; title: string; lead: string; children: ReactNode; foot?: ReactNode; wide?: boolean;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <main className={s.page}>
      <style nonce={nonce} dangerouslySetInnerHTML={{ __html: css }} />
      <span className={s.aurora} aria-hidden />
      <span className={s.grain} aria-hidden />
      <span className={s.mark} aria-hidden>{schoolInitials(name)}</span>
      <div className={wide ? `${s.card} ${s.wide}` : s.card}>
        <div className={s.crest}>
          <span className={s.mono} aria-hidden>{schoolInitials(name)}</span>
          <div><p className={s.school}>{name}</p>{place ? <p className={s.place}>{place}</p> : null}</div>
        </div>
        <h1 className={s.title}>{title}</h1>
        <p className={s.lead}>{lead}</p>
        {children}
        {foot ? <div className={s.foot}>{foot}</div> : null}
      </div>
    </main>
  );
}
