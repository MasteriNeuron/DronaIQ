import Link from "@/components/marketing/MLink";
import { COMPANY_FACTS } from "@/lib/legal/company";
import { POLICIES, legalHref } from "@/lib/legal/policies";
import { ArrowRight, MessageCircle, MonitorPlay } from "lucide-react";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { MobileNav, type NavGroup } from "@/components/marketing/MobileNav";
import { MarketingMegaNav } from "@/components/marketing/MarketingMegaNav";
import { PHILOSOPHY_NAV, PLATFORM_CORE, PLATFORM_WORKSPACES, RESOURCES_NAV, SOLUTIONS_NAV, WEBSITES_NAV } from "@/lib/marketing/nav-data";
import { waLink } from "@/lib/marketing/site";
import { QUOTES } from "@/lib/marketing/catalog";

const GROUPS: NavGroup[] = [
  {
    label: "Platform",
    href: "/platform",
    items: [
      ...[...PLATFORM_WORKSPACES, ...PLATFORM_CORE].map((i) => ({ href: i.href, label: i.label })),
      { href: "/integrations", label: "Integrations marketplace" },
    ],
  },
  { label: "Solutions", items: SOLUTIONS_NAV.map((i) => ({ href: i.href, label: i.label })) },
  { label: "School Websites", items: WEBSITES_NAV.map((i) => ({ href: i.href, label: i.label })) },
  { label: "Our Philosophy", items: PHILOSOPHY_NAV.map((i) => ({ href: i.href, label: i.label })) },
  { label: "Resources", items: RESOURCES_NAV.map((i) => ({ href: i.href, label: i.label })) },
  { label: "Pricing", href: "/pricing", items: [] },
];

export function MarketingHeader() {
  return (
    <header className="dq-header sticky top-0 z-40 text-dq-navy">
      <div className="relative mx-auto flex max-w-[84rem] items-center justify-between gap-4 px-5 py-3">
        <Link href="/" aria-label="DronaIQ home" className="shrink-0">
          <BrandWordmark size="md" />
        </Link>
        <MarketingMegaNav />
        <div className="flex items-center gap-2">
          <Link
            href="/login"
            className="hidden whitespace-nowrap rounded-lg px-3 py-2 text-[15px] font-semibold text-dq-navy transition-colors hover:text-dq-saffron-hover sm:inline-flex"
          >
            Sign In
          </Link>
          <Link
            href="/signup"
            className="dq-btn-saffron dq-sheen inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-4 py-2.5 text-[15px]"
          >
            Start Free Trial
            <ArrowRight className="h-4 w-4" />
          </Link>
          <MobileNav groups={GROUPS} />
        </div>
      </div>
      <div className="dq-tricolor" />
    </header>
  );
}

const FOOT: { title: string; links: [string, string][] }[] = [
  {
    title: "Platform",
    links: [
      ["All modules", "/platform"],
      ["4 Role Portals", "/platform/role-portals"],
      ["School AI Companion", "/platform/school-ai-companion"],
      ["Ops Early-Warning", "/platform/ops-intelligence"],
      ["ClearPay & Fees", "/platform/fee-management"],
      ["Admissions & CRM", "/platform/admission-management"],
      ["Magazine & Social Studio", "/platform/school-magazine-studio"],
      ["Live Demo School", "/demo"],
      ["Integrations", "/integrations"],
    ],
  },
  {
    title: "Solutions",
    links: [
      ["For Principals", "/solutions/principals"],
      ["For Administrators", "/solutions/administrators"],
      ["For Teachers", "/solutions/teachers"],
      ["For Accounts Teams", "/solutions/accounts-teams"],
      ["For Parents", "/solutions/parents"],
      ["For Students", "/solutions/students"],
      ["For School Trusts", "/solutions/school-trusts"],
      ["Live demo school", "/demo"],
    ],
  },
  {
    title: "Resources",
    links: [
      ["Product Tour", "/resources/product-tour"],
      ["Guides", "/resources/guides"],
      ["CBSE Disclosure Guide", "/resources/cbse-disclosure-guide"],
      ["Privacy Guide", "/resources/dpdp-privacy-guide"],
      ["Fee Collection by UPI", "/resources/school-fee-collection-upi"],
      ["CBSE Affiliation Checklist", "/resources/cbse-affiliation-checklist"],
      ["FAQs", "/faq"],
      ["Support", "/support"],
      ["Readiness check", "/dpdp-readiness-check"],
      ["Pricing", "/pricing"],
    ],
  },
  {
    title: "Company",
    links: [
      ["About DronaIQ", "/company/about"],
      ["Our Philosophy", "/philosophy/indian-educational-heritage"],
      ["Our Approach", "/company/our-approach"],
      ["Security & Privacy", "/company/security"],
      ["Why DronaIQ", "/company/why-dronaiq"],
      ["Partners", "/company/partners"],
      ["Contact", "/company/contact"],
      ["Sign In", "/login"],
    ],
  },
];

export function MarketingFooter() {
  return (
    <footer className="dq-sec-teal relative overflow-hidden">
      <div className="dq-jaali" aria-hidden />
      <div className="relative mx-auto max-w-[84rem] px-5 py-20">
        <div className="grid gap-12 lg:grid-cols-[1.3fr_2.2fr]">
          <div>
            <BrandWordmark size="md" onDark />
            <p lang="sa" className="dq-sanskrit mt-8 text-3xl text-dq-gold-soft">
              {QUOTES.jyoti.sa}
            </p>
            <p className="dq-serif-i mt-2 text-2xl text-white/85">{QUOTES.jyoti.en}</p>
            <p className="mt-6 max-w-sm text-[15px] leading-relaxed text-white/70">
              Wisdom in its roots. Intelligence in its design. Progress in its purpose. DronaIQ is the AI-native School Operating System and campus website platform for Indian institutions.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <a
                className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm"
                href={waLink("Hello DronaIQ, I'd like to know more.")}
              >
                <MessageCircle className="h-4 w-4" />
                Chat on WhatsApp
              </a>
              <Link
                className="dq-btn-ghost inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold"
                href="/company/contact"
              >
                Contact us
              </Link>
            </div>
          </div>
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
            {FOOT.map((c) => (
              <div key={c.title}>
                <p className="dq-eyebrow text-dq-gold-soft">{c.title}</p>
                <ul className="mt-5 space-y-2.5 text-[15px]">
                  {c.links.map(([l, h]) => (
                    <li key={`${l}-${h}`}>
                      <Link className="text-white/75 transition-colors hover:text-white" href={h}>
                        {l}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <nav aria-label="Legal" className="mt-14 border-t border-white/10 pt-6">
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
            {POLICIES.map((p) => <li key={p.slug}><Link href={legalHref(p.slug)} className="text-white/75 hover:text-white">{p.short}</Link></li>)}
            <li><Link href="/support" className="text-white/75 hover:text-white">Support</Link></li>
            <li><Link href="/site-map" className="text-white/75 hover:text-white">Site map</Link></li>
          </ul>
        </nav>
        <div className="mt-6 space-y-1 text-xs text-white/55">
          <p>
            Readiness tools are self-assessments, not legal advice. Dashboard figures on this site are sample data. Sanskrit verses are shown with traditional attributions.
          </p>
          <p>
            Looking for a college product?{" "}
            <Link href="/colleges" className="underline">
              Read this
            </Link>
            .
          </p>
        </div>
      </div>
      <div className="relative border-t border-white/10 bg-black/10">
        <div className="mx-auto flex max-w-[84rem] flex-wrap items-center justify-between gap-3 px-5 py-4 text-xs text-white/60">
          <p>© {new Date().getFullYear()} {COMPANY_FACTS.legalName}. All rights reserved. Made in {COMPANY_FACTS.city}, India.</p>
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-white/80">
            <span className="dq-pulse h-2 w-2 rounded-full bg-emerald-400" />
            All systems operational
          </p>
        </div>
      </div>
      <div className="dq-tricolor" />
      <div className="fixed bottom-4 right-4 z-40 flex items-center gap-1 rounded-full bg-dq-navy/95 p-1 text-sm font-semibold text-white shadow-2xl ring-1 ring-white/10 backdrop-blur">
        <a
          href={waLink("Hello DronaIQ, I'd like to know more.")}
          aria-label="Chat on WhatsApp"
          className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 hover:bg-white/10"
        >
          <MessageCircle className="h-4 w-4 text-dq-gold-soft" />
          WhatsApp
        </a>
        <Link
          href="/demo"
          aria-label="Open the live demo"
          className="dq-btn-saffron inline-flex items-center gap-1.5 rounded-full px-3.5 py-2"
        >
          <MonitorPlay className="h-4 w-4" />
          Live Demo
        </Link>
      </div>
    </footer>
  );
}
