import type { Metadata } from "next";
import Image from "next/image";
import { PreschoolPage } from "@/components/site/preschool/PreschoolPage";
import { PreschoolChrome } from "@/components/site/preschool/PreschoolChrome";
import { preschoolChromeCss } from "@/lib/site/preschool/chrome";
import { PRESCHOOL_DESIGNS, PRESCHOOL_SHOWCASE, preschoolDesign } from "@/lib/site/preschool/catalog";
import { sampleContent, toValues } from "@/lib/site/preschool/content";
import { canonicalUrl } from "@/lib/seo/platform";

export const metadata: Metadata = {
  title: "Pre-school website designs",
  description: `${PRESCHOOL_DESIGNS.length} pre-school and play school website designs, each shown with a sample pre-school.`,
  alternates: { canonical: canonicalUrl("/demo/preschool") },
  robots: { index: false, follow: true },
};

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** The pre-school designs on a sample pre-school: a gallery, and each design as a full page with ?design=<id>. */
export default async function PreschoolDemo({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const design = preschoolDesign(one(sp.design));
  if (design) {
    const i = PRESCHOOL_DESIGNS.indexOf(design);
    const prev = PRESCHOOL_DESIGNS[(i - 1 + PRESCHOOL_DESIGNS.length) % PRESCHOOL_DESIGNS.length]!;
    const next = PRESCHOOL_DESIGNS[(i + 1) % PRESCHOOL_DESIGNS.length]!;
    const sample = sampleContent(design.sampleName, design.sample);
    return (
      <PreschoolChrome design={design} lang="en" contact={{ phone: sample.contact.phone, whatsappNumber: sample.contact.whatsapp, schoolName: sample.name }}>
        <PreschoolPage design={design} values={toValues(sample)} enquirySlug={null} demo extraCss={preschoolChromeCss(design.id)} />
        <nav aria-label="Pre-school designs" className="fixed bottom-[4.5rem] left-1/2 md:bottom-4 z-[90] flex -translate-x-1/2 items-center gap-1 rounded-full border border-black/10 bg-white/95 p-1 text-sm font-semibold text-slate-900 shadow-lg">
          <a href={`/demo/preschool?design=${prev.id}`} className="rounded-full px-3 py-2 hover:bg-slate-100" aria-label={`Previous design: ${prev.name}`}>‹</a>
          <a href="/demo/preschool" className="rounded-full px-3 py-2 hover:bg-slate-100">{design.n}. {design.name} · all designs</a>
          <a href={`/demo/preschool?design=${next.id}`} className="rounded-full px-3 py-2 hover:bg-slate-100" aria-label={`Next design: ${next.name}`}>›</a>
        </nav>
      </PreschoolChrome>
    );
  }
  const set = one(sp.set);
  const list = PRESCHOOL_DESIGNS.filter((d) => !set || d.set === set);
  const tab = (label: string, href: string, on: boolean) => (
    <a href={href} aria-current={on ? "page" : undefined} className={`rounded-full px-4 py-2 text-sm font-semibold ${on ? "bg-slate-900 text-white" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50"}`}>{label}</a>
  );
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-7xl">
        <h1 className="text-3xl font-bold text-slate-900">Pre-school website designs</h1>
        <p className="mt-2 max-w-2xl text-slate-600">
          {PRESCHOOL_DESIGNS.length} designs for pre-schools and play schools, each shown with a sample school. Open one to see the whole page; your own photos,
          programmes and notices replace the sample. Three designs come with every plan; the rest come with Foundation and above.
        </p>
        <div className="mt-6 flex flex-wrap gap-2">
          {tab(`All ${PRESCHOOL_DESIGNS.length}`, "/demo/preschool", !set)}
          {tab(`Themed (${PRESCHOOL_DESIGNS.filter((d) => d.set === "themed").length})`, "/demo/preschool?set=themed", set === "themed")}
          {tab(`Classic (${PRESCHOOL_DESIGNS.filter((d) => d.set === "kit").length})`, "/demo/preschool?set=kit", set === "kit")}
        </div>
        <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((d) => (
            <li key={d.id}>
              <a href={`/demo/preschool?design=${d.id}`} className="group block overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200 transition hover:-translate-y-0.5 hover:shadow-md">
                <span className="relative block aspect-[16/10] overflow-hidden bg-slate-100">
                  <Image src={`/photos/preschool-designs/${d.id}.webp`} alt="" fill sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" className="object-cover object-top" />
                </span>
                <span className="flex items-center justify-between gap-2 px-4 py-3">
                  <span className="font-semibold text-slate-900">{d.n}. {d.name}</span>
                  {PRESCHOOL_SHOWCASE.includes(d.id) ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Every plan</span> : <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">Premium</span>}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </main>
  );
}
