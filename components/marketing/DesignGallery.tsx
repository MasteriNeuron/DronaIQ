import Image from "next/image";
import Link from "@/components/marketing/MLink";
import { PRESCHOOL_DESIGN_COUNT } from "@/lib/site/preschool/catalog";
import { ArrowRight } from "lucide-react";
import { DESIGN_COMBINATIONS, LAYOUTS, LAYOUT_COUNT, PALETTE_COUNT, buildPalette, type LayoutId, type PhotoArrangement } from "@/lib/site/design";

const PHOTO: Record<PhotoArrangement, string> = {
  wash: "Full-height photo slider that fades softly into the page",
  curve: "Photo slider behind a curved edge with two colour bands",
  cover: "Photo slider across the whole first screen",
  split: "Photo slider filling the right half, crisp straight edge",
};

const demo = (layout: string, palette: string) => `/demo?layout=${layout}&palette=${palette}`;

/**
 * Every school-website layout with a real screenshot (public/photos/site-designs, taken from the demo school) and its ten
 * own palettes. Each swatch opens the live demo in that exact look. Swatches are SVG fills, not style attributes (strict CSP).
 */
export function DesignGallery({ only }: { only?: readonly LayoutId[] } = {}) {
  const list = only ? LAYOUTS.filter((l) => only.includes(l.id)) : LAYOUTS;
  return (
    <div>
      <dl className="grid gap-4 sm:grid-cols-3">
        {[
          [String(LAYOUT_COUNT), "layouts", "Each with its own type, hero, cards and motion"],
          [String(PALETTE_COUNT), "colour palettes", "Every colour pair checked for readable text"],
          [DESIGN_COMBINATIONS.toLocaleString("en-IN"), "ready designs", "Any palette works with any layout"],
        ].map(([n, label, note]) => (
          <div key={label} className="flex flex-col-reverse rounded-2xl border border-dq-gold/30 bg-white p-5">
            <dt className="mt-1 text-sm text-dq-charcoal"><b className="font-semibold text-dq-navy">{label}</b>. {note}</dt>
            <dd className="font-display text-4xl font-bold text-dq-navy">{n}</dd>
          </div>
        ))}
      </dl>

      <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((l) => {
          const pals = l.palettes.map(buildPalette);
          const first = pals[0]!;
          return (
            <li key={l.id} className="flex flex-col overflow-hidden rounded-2xl border border-dq-gold/30 bg-white shadow-sm">
              <Link href={demo(l.id, first.id)} className="group block overflow-hidden" aria-label={`Open the ${l.name} layout in the live demo`}>
                <Image src={`/photos/site-designs/${l.id}.webp`} alt={`The ${l.name} school website layout on the demo school`} width={960} height={600}
                  sizes="(min-width:1024px) 28rem, (min-width:640px) 45vw, 100vw" className="aspect-[16/10] w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.03]" />
              </Link>
              <div className="flex flex-1 flex-col p-5">
                <h3 className="text-xl font-bold text-dq-navy">{l.name}</h3>
                <p className="mt-1 text-sm text-dq-charcoal">{l.blurb}</p>
                <p className="mt-2 text-xs font-medium text-dq-saffron-hover">{PHOTO[l.photo]}</p>
                <ul className="mt-4 flex flex-wrap gap-1.5" aria-label={`${l.name} colour palettes`}>
                  {pals.map((p) => (
                    <li key={p.id}>
                      <Link href={demo(l.id, p.id)} title={p.name} aria-label={`${l.name} in ${p.name}`} className="block rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dq-saffron">
                        <svg viewBox="0 0 20 20" className="h-6 w-6" aria-hidden>
                          <circle cx="10" cy="10" r="9.5" fill={p.primary} />
                          <path d="M10 .5a9.5 9.5 0 0 1 0 19z" fill={p.accent} />
                          <circle cx="10" cy="10" r="9.5" fill="none" stroke={p.line} />
                        </svg>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link href={demo(l.id, first.id)} className="mt-5 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-dq-navy underline decoration-dq-saffron underline-offset-4">
                  Try {l.name} live<ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </div>
            </li>
          );
        })}
      </ul>
      {only ? null : (
        <p className="mt-8 text-sm text-dq-navy/80">
          Running a pre-school or play school?{" "}
          <Link href="/demo/preschool" className="font-semibold text-dq-navy underline decoration-dq-saffron underline-offset-4">See the {PRESCHOOL_DESIGN_COUNT} pre-school designs</Link>
        </p>
      )}
    </div>
  );
}
