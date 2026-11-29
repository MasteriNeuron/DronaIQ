import Link from "next/link";
import { ChevronDown, GraduationCap, Mail, MapPin, Phone, Palette, ArrowUpRight } from "lucide-react";
import { NAV, SCHOOL } from "@/lib/site/school/aarohan";
import { SchoolMobileNav } from "./SchoolClient";
import { THEMES } from "@/lib/site/context";

const THEME_LABEL: Record<(typeof THEMES)[number], string> = {
  "evergreen-heritage": "Evergreen Heritage", "royal-oxford": "Royal Ivory", "gurukul-terracotta": "Gurukul Amber", "linear-slate": "Linear Teal", "scholar-burgundy": "Scholar Royal",
};

export function Logo({ light }: { light?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${light ? "bg-white/15 ring-1 ring-white/30" : "bg-primary"} text-on-primary shadow-md`}><GraduationCap className="h-6 w-6 text-accent" /></span>
      <span className="leading-tight"><span className={`block text-base font-extrabold sm:whitespace-nowrap sm:text-lg tracking-tight ${light ? "text-white" : "text-primary"}`}>{SCHOOL.name}</span><span className={`block text-[11px] font-semibold uppercase tracking-[0.14em] ${light ? "text-white/70" : "text-muted"}`}>{SCHOOL.tagline}</span></span>
    </span>
  );
}

export function SchoolHeader() {
  return (
    <header className="sticky top-0 z-50">
      <div className="bg-primary text-on-primary text-xs sm:text-[13px]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
          <span className="inline-flex items-center gap-2 font-semibold"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" aria-hidden />Admissions Open {SCHOOL.nextSession}</span>
          <span className="opacity-85">Academic Session {SCHOOL.session}</span>
          <span className="ml-auto flex flex-wrap items-center gap-x-5 gap-y-1">
            <a href={`tel:${SCHOOL.phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-1.5 hover:underline"><Phone className="h-3.5 w-3.5" />{SCHOOL.phone} (Demo)</a>
            <a href={`mailto:${SCHOOL.email}`} className="hidden items-center gap-1.5 hover:underline sm:inline-flex"><Mail className="h-3.5 w-3.5" />{SCHOOL.email} (Demo)</a>
          </span>
        </div>
      </div>
      <div className="border-b border-line bg-surface/95 backdrop-blur">
        <nav aria-label="Main" className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
          <a href="#top" aria-label={`${SCHOOL.name} home`}><Logo /></a>
          <ul className="ml-auto hidden items-center lg:flex">
            {NAV.map((g) => g.items?.length ? (
              <li key={g.label} className="site-menu-item relative">
                <a href={g.href} className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-2 text-[14.5px] font-semibold text-primary hover:text-accent">{g.label}<ChevronDown className="site-chev h-3.5 w-3.5" /></a>
                <div className="site-menu-panel pt-3"><ul className="site-card grid w-[22rem] gap-0.5 p-3">
                  {g.items.map((i) => (<li key={`${g.label}-${i.label}`}><a href={i.href} className="flex items-start justify-between gap-3 rounded-xl p-2.5 hover:bg-tint"><span><span className="block text-sm font-semibold text-primary">{i.label}</span>{i.desc ? <span className="block text-xs text-muted">{i.desc}</span> : null}</span>{i.href.startsWith("/") ? <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 text-accent" /> : null}</a></li>))}
                </ul></div>
              </li>
            ) : (<li key={g.label}><a href={g.href} className="whitespace-nowrap rounded-lg px-2.5 py-2 text-[14.5px] font-semibold text-primary hover:text-accent">{g.label}</a></li>))}
          </ul>
          <span className="hidden lg:block"><a href="#enquiry" className="site-btn whitespace-nowrap !py-2.5 text-sm">Apply for Admission</a></span>
          <span className="ml-auto lg:hidden"><SchoolMobileNav nav={NAV} name={SCHOOL.name} applyHref="#enquiry" /></span>
        </nav>
      </div>
    </header>
  );
}

export function SchoolFooter() {
  const cols: [string, [string, string][]][] = [
    ["Quick Links", [["About Us", "#about"], ["Academics", "#academics"], ["Facilities", "#facilities"], ["Student Life", "#student-life"], ["Contact", "#contact"]]],
    ["Admissions", [["Admissions 2027–28", "#admissions"], ["Enquiry Form", "#enquiry"], ["Fee Structure (Demo)", "/downloads/drona-fee-structure-sample.pdf"], ["Admission Procedure", "/downloads/drona-admission-procedure-sample.pdf"]]],
    ["Parents", [["Notice Board", "#notices"], ["Parent Resources", "#parents"], ["Photo Gallery", "#gallery"], ["News & Events", "#news"], ["Mandatory Disclosure", "/demo/mandatory-public-disclosure"]]],
  ];
  return (
    <footer id="contact" className="site-footer relative overflow-hidden bg-primary text-on-primary">
      <div className="site-footer-rule" aria-hidden />
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 lg:grid-cols-[1.4fr_2fr]">
        <div>
          <Logo light />
          <p className="dq-sanskrit mt-6 text-2xl text-accent">{SCHOOL.mottoSa}</p>
          <p className="mt-1 italic opacity-80">{SCHOOL.mottoEn}</p>
          <p className="mt-5 max-w-sm text-sm leading-relaxed opacity-80">{SCHOOL.philosophy} A fictional demonstration school, built on a DronaIQ school website.</p>
          <address className="mt-6 space-y-2 text-sm not-italic opacity-90">
            <p className="flex items-start gap-2"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" />{SCHOOL.address}</p>
            <p className="flex items-center gap-2"><Phone className="h-4 w-4 text-accent" />{SCHOOL.phone} (Demo)</p>
            <p className="flex items-center gap-2"><Mail className="h-4 w-4 text-accent" />{SCHOOL.email} (Demo)</p>
          </address>
          <p className="mt-5 flex gap-2 text-xs opacity-70" aria-label="Social media placeholders">{["Facebook", "Instagram", "YouTube"].map((s) => (<span key={s} className="rounded-full border border-white/25 px-3 py-1" title="Demo placeholder, not a real account">{s}</span>))}</p>
        </div>
        <div className="grid gap-8 sm:grid-cols-3">
          {cols.map(([t, links]) => (
            <div key={t}><p className="text-xs font-bold uppercase tracking-[0.16em] text-accent">{t}</p>
              <ul className="mt-4 space-y-2.5 text-sm">{links.map(([l, h]) => (<li key={l}><a href={h} className="opacity-85 hover:opacity-100 hover:underline">{l}</a></li>))}</ul></div>
          ))}
        </div>
      </div>
      <div className="border-t border-white/15">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs opacity-80">
          <p>© {new Date().getFullYear()} {SCHOOL.name}. Fictional demonstration school.</p>
          <p className="flex flex-wrap gap-x-5"><span title="Demo placeholder">Privacy Policy (demo placeholder)</span><span title="Demo placeholder">Terms and Conditions (demo placeholder)</span>
            <Link href="https://dronaiq.in" className="hover:underline">Website powered by DronaIQ</Link></p>
        </div>
      </div>
    </footer>
  );
}

/** Small switcher so visitors can see the same school in each of the five themes. */
export function ThemeSwitcher({ current }: { current: string }) {
  return (
    <nav aria-label="Theme preview" className="fixed bottom-5 left-4 z-40 md:left-6">
      <details className="group rounded-2xl border border-line bg-surface shadow-xl">
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-semibold text-primary"><Palette className="h-4 w-4 text-accent" />Theme: {THEME_LABEL[current as (typeof THEMES)[number]] ?? current}</summary>
        <ul className="space-y-1 border-t border-line p-2">
          {THEMES.map((t) => (<li key={t}><a href={`?theme=${t}`} aria-current={current === t || undefined} className={`block rounded-lg px-3 py-1.5 text-sm ${current === t ? "bg-primary text-on-primary" : "hover:bg-tint"}`}>{THEME_LABEL[t]}</a></li>))}
        </ul>
      </details>
    </nav>
  );
}
