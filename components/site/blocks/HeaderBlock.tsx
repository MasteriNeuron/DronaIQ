import Link from "next/link";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { safeHref, whatsappLink } from "@/lib/security/safeHref";
import { SITE_URL } from "@/lib/marketing/site";
import { BookOpen, Bell, ChevronDown, FileText, Images, Info, Mail, Search, UserPlus, Home, type LucideIcon } from "lucide-react";
import { qs, siteHref, type BlockEnv } from "../types";
import { TopbarStudio } from "../sections/Studio2";

/** Icons for the "Icon + label" nav bar, picked from what each link is about. */
const NAV_ICON: [RegExp, LucideIcon][] = [[/galler|photo/i, Images], [/about|principal|\bmission|vision/i, Info], [/academ|curric|class/i, BookOpen], [/admiss|apply|enrol/i, UserPlus], [/notice|news|event/i, Bell], [/disclos|document|policy/i, FileText], [/contact|reach|visit/i, Mail]];
const navIcon = (href: string, label: string) => NAV_ICON.find(([re]) => re.test(href) || re.test(label))?.[1] ?? Home;

const dial = (p?: string) => (p ? `tel:${p.replace(/[^\d+]/g, "")}` : undefined);

export function HeaderBlock({ c, env }: { c: BlockContent<"header">; env: BlockEnv }) {
  const wa = whatsappLink(c.whatsappNumber ?? env.whatsappNumber, `Hello ${env.tenantName}, I have a query.`);
  const t = (v: Parameters<typeof tr>[0]) => tr(v, env.lang);
  const other = env.lang === "hi" ? "en" : "hi";
  const hi = env.lang === "hi";
  const tel = dial(c.phone);
  const ticker = [...(c.admissionTicker ? [c.admissionTicker] : []), ...c.announcements];
  const disclosure = siteHref(env, "/mandatory-public-disclosure");
  const initial = env.tenantName.replace(/^(The|St\.?|Saint)\s+/i, "").charAt(0).toUpperCase();
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/95 backdrop-blur" data-nav-layout={env.sections?.nav?.layout} data-nav-style={env.sections?.nav?.style}>
      <a href="#main" className="skip-link">{env.lang === "hi" ? "मुख्य सामग्री पर जाएँ" : "Skip to content"}</a>
      {c.utility && env.sections?.topbar ? <TopbarStudio c={c} design={env.sections.topbar} env={env} /> : null}
      {c.utility && !env.sections?.topbar && (
        <div className="bg-primary text-on-primary text-xs sm:text-sm" role="region" aria-label="Utility and compliance">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-1.5">
            {ticker.length > 0 && (
              <div className="dq-ticker min-w-0 flex-1 basis-56 overflow-hidden" aria-label="Admissions">
                <div className="dq-ticker-track gap-12">
                  {[...ticker, ...ticker].map((a, i) => (
                    <span key={i} aria-hidden={i >= ticker.length || undefined} className="inline-flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-accent" aria-hidden />{t(a)}</span>
                  ))}
                </div>
              </div>
            )}
            <ul className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
              {tel && <li className="hidden sm:list-item"><a href={tel} className="hover:underline">{c.phone}</a></li>}
              {wa && <li className="hidden sm:list-item"><a href={wa} rel="noopener" className="hover:underline">WhatsApp</a></li>}
              <li><a href={disclosure} className="hover:underline">{hi ? "CBSE अनिवार्य प्रकटीकरण" : "CBSE Mandatory Disclosure"}</a></li>
              {c.bilingual && (
                <li><a hrefLang={other} href={qs(env, { lang: other === "hi" ? "hi" : undefined })} className="rounded-full border border-on-primary/40 px-2 py-0.5 hover:bg-on-primary/10"
                  aria-label={other === "hi" ? "हिन्दी में देखें" : "View in English"}>{other === "hi" ? "हिन्दी" : "English"}</a></li>
              )}
              <li><a href={`${SITE_URL}/login`} className="font-semibold underline underline-offset-2">{hi ? "स्कूल पोर्टल लॉगिन" : "School Portal Login"}</a></li>
            </ul>
          </div>
        </div>
      )}
      <nav className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3" aria-label="Main">
        <Link href={env.sitePrefix || "/"} className="flex items-center gap-3 font-display text-lg font-semibold text-primary sm:text-xl">
          <span aria-hidden className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-on-primary">{initial}</span>
          <span className="leading-tight">{env.tenantName}{c.affiliationNo ? <span className="block font-sans text-[11px] font-normal text-muted">{env.lang === "hi" ? "CBSE सम्बद्धता क्र." : "CBSE Affiliation No."} {c.affiliationNo}</span> : null}</span>
        </Link>
        <ul className="site-nav-links ml-auto hidden items-center gap-5 text-sm md:flex">
          {c.nav.map((n, i) => { const Icon = navIcon(n.href, t(n.label)); const kids = n.children ?? []; return (
            <li key={i} className={kids.length ? "site-dd" : undefined}>
              <a className="hover:text-accent" href={siteHref(env, safeHref(n.href))}><Icon className="site-nav-icon" aria-hidden />{t(n.label)}{kids.length ? <ChevronDown className="site-dd-chev" aria-hidden /> : null}</a>
              {/* Opens on hover and on keyboard focus (Tab moves into it): CSS only, no client script */}
              {kids.length ? <ul className="site-dd-panel" aria-label={t(n.label)}>{kids.map((k, j) => <li key={j}><a className="site-dd-link" href={siteHref(env, safeHref(k.href))}>{t(k.label)}</a></li>)}</ul> : null}
            </li>
          ); })}
        </ul>
        {env.sections?.nav?.layout === 13 ? <a className="site-nav-find" href={siteHref(env, "/#notices")}><Search className="h-4 w-4" aria-hidden />{hi ? "सूचनाएँ खोजें" : "Find a notice"}</a> : null}
        {!c.utility && c.bilingual && (
          <a className="ml-auto rounded-full border border-line px-3 py-1 text-sm dq-press md:ml-0" hrefLang={other}
             href={qs(env, { lang: other === "hi" ? "hi" : undefined })}>{other === "hi" ? "हिन्दी" : "English"}</a>
        )}
        <a href={siteHref(env, "/#admissions")} className="site-btn dq-press ml-auto hidden !px-5 !py-2 text-sm md:ml-0 md:inline-flex">{hi ? "प्रवेश हेतु आवेदन" : "Apply Now"}</a>
        {/* Phones and small tablets: the same links in a menu (a <details>, so it works without client JS) */}
        <details className="site-menu ml-auto md:hidden">
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-line px-3.5 py-2 text-sm font-semibold text-primary" aria-label={hi ? "मेनू" : "Menu"}>
            <span aria-hidden className="site-menu-bars" />{hi ? "मेनू" : "Menu"}
          </summary>
          <div className="site-mnav-panel absolute inset-x-0 top-full border-b border-line bg-bg px-4 pb-4 pt-2 shadow-lg">
            <ul className="divide-y divide-line">
              {c.nav.map((n, i) => (
                <li key={i}><a className="block py-3 text-base font-medium text-fg" href={siteHref(env, safeHref(n.href))}>{t(n.label)}</a>
                  {n.children?.length ? <ul className="site-mnav-sub">{n.children.map((k, j) => <li key={j}><a href={siteHref(env, safeHref(k.href))}>{t(k.label)}</a></li>)}</ul> : null}
                </li>
              ))}
              {tel ? <li><a className="block py-3 text-base text-fg" href={tel}>{hi ? "कॉल करें" : "Call"} {c.phone}</a></li> : null}
            </ul>
            <a href={siteHref(env, "/#admissions")} className="site-btn dq-press mt-3 flex w-full justify-center !py-2.5">{hi ? "प्रवेश हेतु आवेदन" : "Apply Now"}</a>
          </div>
        </details>
      </nav>
    </header>
  );
}
