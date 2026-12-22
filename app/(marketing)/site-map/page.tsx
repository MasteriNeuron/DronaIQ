import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { COMPANY, INTEGRATIONS, MODULES, PHILOSOPHY, RESOURCES, SOLUTIONS, WEBSITES, CATEGORIES, STATUS_LABEL } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { POLICIES, legalHref } from "@/lib/legal/policies";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { Hero } from "@/components/marketing/PageParts";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/site-map",
  title: "Site map",
  description: "Every page on dronaiq.in in one place: school ERP modules, solutions by role, integrations, school websites, guides, pricing, FAQ and company pages.",
});

/** Catalogue pages live at /<section>/<slug>; every slug here comes from the catalogue, so each link resolves. */
const at = (section: string, slug: string) => `/${section}/${slug}`;

type Group = { title: string; links: { href: string; label: string; note?: string }[] };

/** Human-readable site map: every indexable page, grouped the way the menus are, so people and crawlers can reach all of them. */
export default function SiteMapPage() {
  const groups: Group[] = [
    { title: "Start here", links: [
      { href: "/", label: "Home" }, { href: "/platform", label: "All modules" }, { href: "/pricing", label: "Pricing" }, { href: "/faq", label: "FAQ" },
      { href: "/resources/product-tour", label: "Product tour" }, { href: "/dpdp-readiness-check", label: "DPDP readiness check" }, { href: "/signup", label: "Start free trial" },
    ] },
    ...CATEGORIES.map((c) => ({ title: c.name, links: MODULES.filter((m) => m.category === c.id).map((m) => ({ href: at("platform", m.slug), label: m.name, note: m.status === "available" ? undefined : STATUS_LABEL[m.status] })) })),
    { title: "Solutions by role", links: SOLUTIONS.map((s) => ({ href: at("solutions", s.slug), label: `For ${s.name}` })) },
    { title: "Integrations", links: [{ href: "/integrations", label: "Integrations marketplace" }, ...INTEGRATIONS.map((i) => ({ href: at("integrations", i.slug), label: i.name, note: i.status === "available" ? undefined : STATUS_LABEL[i.status] }))] },
    { title: "School websites", links: WEBSITES.map((w) => ({ href: at("websites", w.slug), label: w.name })) },
    { title: "Resources", links: RESOURCES.filter((r) => r.slug !== "faqs").map((r) => ({ href: at("resources", r.slug), label: r.name })) },
    { title: "Our philosophy", links: PHILOSOPHY.map((p) => ({ href: at("philosophy", p.slug), label: p.name })) },
    { title: "Company", links: COMPANY.map((c) => ({ href: at("company", c.slug), label: c.name })) },
    { title: "Support and legal", links: [{ href: "/support", label: "Support" }, ...POLICIES.map((p) => ({ href: legalHref(p.slug), label: p.title }))] },
  ];
  return (
    <>
      <JsonLdScript data={buildBreadcrumbListSchema([{ name: "Home", path: "/" }, { name: "Site map", path: "/site-map" }])} />
      <Hero trail={[{ label: "Site map" }]} title="Site map" tagline="Every page on DronaIQ, grouped by topic." iconKey="Layers" />
      <section className="bg-dq-ivory">
        <div className="mx-auto grid max-w-[84rem] gap-10 px-5 py-14 sm:grid-cols-2 md:py-20 lg:grid-cols-3">
          {groups.map((g) => (
            <nav key={g.title} aria-label={g.title}>
              <h2 className="dq-eyebrow text-dq-saffron-hover">{g.title}</h2>
              <ul className="mt-4 space-y-2">
                {g.links.map((l) => (
                  <li key={l.href}><Link href={l.href} className="text-[15px] font-medium text-dq-navy underline-offset-4 hover:underline">{l.label}</Link>{l.note ? <span className="ml-2 text-xs text-dq-charcoal/70">({l.note})</span> : null}</li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </section>
    </>
  );
}
