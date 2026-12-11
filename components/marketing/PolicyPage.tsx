import Link from "@/components/marketing/MLink";
import { createElement } from "react";
import { ArrowRight, CalendarDays, CheckCircle2 } from "lucide-react";
import { Hero } from "@/components/marketing/PageParts";
import { IconCards } from "@/components/marketing/EditorialBlocks";
import { icon } from "@/components/marketing/icons";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { COMPANY_FACTS } from "@/lib/legal/company";
import { POLICIES, legalHref, type Block, type Policy } from "@/lib/legal/policies";

function BlockView({ b }: { b: Block }) {
  if (typeof b === "string") return <p className="text-[16.5px] text-dq-charcoal/85">{b}</p>;
  if ("list" in b) {
    return (
      <ul className="space-y-2.5">
        {b.list.map((x) => <li key={x} className="flex gap-2.5 text-[16px] text-dq-charcoal/85"><CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-dq-saffron" aria-hidden />{x}</li>)}
      </ul>
    );
  }
  return (
    <div className="overflow-x-auto rounded-2xl border border-dq-line bg-white">
      <table className="w-full min-w-[34rem] text-left text-[15px]">
        <thead className="bg-dq-navy text-white">
          <tr>{b.table.cols.map((c) => <th key={c} scope="col" className="px-4 py-3 font-semibold">{c}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-dq-line">
          {b.table.rows.map((r) => <tr key={r.join("|")} className="align-top">{r.map((c, i) => <td key={i} className={`px-4 py-3 ${i === 0 ? "font-semibold text-dq-navy" : "text-dq-charcoal/85"}`}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** A legal policy: at-a-glance cards, a table of contents that stays in view on wide screens, and the full text in plain English. */
export function PolicyPage({ policy }: { policy: Policy }) {
  const path = legalHref(policy.slug);
  const others = POLICIES.filter((p) => p.slug !== policy.slug);
  return (
    <>
      <JsonLdScript data={buildBreadcrumbListSchema([{ name: "Home", path: "/" }, { name: "Legal", path: "/legal/privacy-policy" }, { name: policy.title, path }])} />
      <Hero trail={[{ label: "Legal" }, { label: policy.title }]} title={policy.title} tagline={policy.intro} iconKey={policy.icon} />
      <section className="bg-dq-ivory">
        <div className="mx-auto max-w-[84rem] px-5 py-12 md:py-16">
          <p className="dq-eyebrow text-dq-saffron-hover">At a glance</p>
          <div className="mt-5"><IconCards items={policy.glance} cols={policy.glance.length >= 4 ? 4 : policy.glance.length === 2 ? 2 : 3} /></div>
        </div>
      </section>
      <section className="bg-white">
        <div className="mx-auto grid max-w-[84rem] gap-10 px-5 py-14 lg:grid-cols-[16rem_minmax(0,1fr)] md:py-20">
          <nav aria-label="On this page" className="lg:sticky lg:top-28 lg:self-start">
            <p className="dq-eyebrow text-dq-charcoal/70">On this page</p>
            <ol className="mt-3 space-y-1 border-l border-dq-line">
              {policy.sections.map((s, i) => (
                <li key={s.id}><a href={`#${s.id}`} className="-ml-px block border-l-2 border-transparent py-1.5 pl-4 text-sm text-dq-navy/75 hover:border-dq-saffron hover:text-dq-navy">{i + 1}. {s.h}</a></li>
              ))}
            </ol>
            <p className="mt-6 flex items-center gap-2 text-xs text-dq-charcoal/70"><CalendarDays className="h-4 w-4" aria-hidden />Effective {COMPANY_FACTS.effectiveDate}</p>
          </nav>
          <article className="dq-policy max-w-3xl space-y-12">
            {policy.sections.map((s, i) => (
              <section key={s.id} aria-labelledby={s.id}>
                <h2 id={s.id} className="font-display text-2xl font-bold text-dq-navy"><span className="mr-2 text-dq-saffron">{i + 1}.</span>{s.h}</h2>
                <div className="mt-4 space-y-4">{s.blocks.map((b, j) => <BlockView key={j} b={b} />)}</div>
              </section>
            ))}
          </article>
        </div>
      </section>
      <section className="bg-dq-ivory">
        <div className="mx-auto max-w-[84rem] px-5 py-12 md:py-16">
          <h2 className="dq-h2 text-dq-navy">Other policies</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {others.map((o) => (
              <li key={o.slug}>
                <Link href={legalHref(o.slug)} className="dq-glass-light flex h-full items-start gap-4 rounded-2xl p-5">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-dq-navy text-white">{createElement(icon(o.icon), { className: "h-5 w-5", "aria-hidden": true })}</span>
                  <span><span className="flex items-center gap-1 font-bold text-dq-navy">{o.title}<ArrowRight className="h-4 w-4 text-dq-saffron" aria-hidden /></span><span className="mt-1 block text-sm text-dq-charcoal/70">{o.description}</span></span>
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-8 text-sm text-dq-charcoal/70">Questions about a policy? Write to <a className="font-semibold text-dq-navy underline underline-offset-2" href={`mailto:${COMPANY_FACTS.supportEmail}`}>{COMPANY_FACTS.supportEmail}</a> or visit <Link href="/support" className="font-semibold text-dq-navy underline underline-offset-2">Support</Link>.</p>
        </div>
      </section>
    </>
  );
}
