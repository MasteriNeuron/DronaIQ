import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { ArrowRight } from "lucide-react";
import { CATEGORIES, MODULES, STATUS_LABEL, modulesIn, type Status } from "@/lib/marketing/catalog";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema, buildSoftwareApplicationSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { icon } from "@/components/marketing/icons";
import { StatusBadge } from "@/components/marketing/StatusBadge";
import { Hero, Section, WalkthroughCta } from "@/components/marketing/PageParts";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/platform",
  title: "School ERP Modules & Platform Overview",
  description: "Explore every DronaIQ school module across portals, academics, ClearPay fees, accounting, HR payroll, campus ops, AI, and compliance—each labelled honestly.",
  image: "platform",
});

export default function PlatformIndex() {
  const count = (s: Status) => MODULES.filter((m) => m.status === s).length;
  return (
    <>
      <JsonLdScript
        data={[
          buildBreadcrumbListSchema([
            { name: "Home", path: "/" },
            { name: "Platform", path: "/platform" },
          ]),
          buildSoftwareApplicationSchema({
            name: "DronaIQ Platform",
            description:
              "Modular Indian K-12 school operating system covering student portals, admissions, academics, finance, HR payroll, campus operations, and governed school AI.",
            path: "/platform",
            featureList: MODULES.filter((m) => m.status === "available" || m.status === "addon").map((m) => m.name),
          }),
        ]}
      />
      <Hero trail={[{ label: "Platform" }]} title="The complete DronaIQ platform" tagline="Four categories, one school workspace. Every module is labelled honestly so you know what you can use today." iconKey="Layers"
        aside={<ul className="dq-glass-dark grid grid-cols-2 gap-3 rounded-2xl p-5 text-white">{(["available", "addon", "in_development", "planned"] as Status[]).map((s) => (<li key={s} className="rounded-xl border border-white/10 bg-white/5 p-3"><p className="tabular font-brand text-2xl font-bold">{count(s)}</p><p className="text-[11px] text-white/65">{STATUS_LABEL[s]}</p></li>))}</ul>} />
      {CATEGORIES.map((c, i) => (
        <Section key={c.id} tone={i % 2 ? "ivory" : "white"} eyebrow={`0${i + 1}`} title={c.name}>
          <p className="-mt-4 mb-6 max-w-2xl text-dq-navy/70">{c.blurb}</p>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {modulesIn(c.id).map((m) => {
              const I = icon(m.icon);
              return (
                <li key={m.slug}><Link href={`/platform/${m.slug}`} className="dq-glass-light dq-sheen group flex h-full flex-col rounded-2xl p-5">
                  <div className="flex items-start justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-saffron/15 text-dq-saffron-hover"><I className="h-5 w-5" /></span><StatusBadge status={m.status} /></div>
                  <h3 className="mt-4 font-bold text-dq-navy">{m.name}</h3><p className="mt-1 flex-1 text-sm text-dq-navy/65">{m.tagline}</p>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-dq-navy">Learn more<ArrowRight className="h-4 w-4 text-dq-saffron" /></span>
                </Link></li>
              );
            })}
          </ul>
        </Section>
      ))}
      <WalkthroughCta />
    </>
  );
}
