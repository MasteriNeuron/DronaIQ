import Image from "next/image";
import { ArrowUpRight } from "lucide-react";
import { Reveal } from "@/components/marketing/Reveal";
import { WORK, type WorkItem } from "@/lib/marketing/work";

const delay = (i: number) => ((i % 4) + 1) as 1 | 2 | 3 | 4;

/** ISRO IQ's own mark (a launch path crossing an orbit), not the ISRO logo. */
function OrbitMark() {
  return (
    <svg viewBox="0 0 32 32" fill="none" aria-hidden className="h-7 w-7">
      <ellipse cx="16" cy="17" rx="12.5" ry="5.2" transform="rotate(-24 16 17)" stroke="currentColor" strokeWidth="1.4" opacity="0.55" />
      <path d="M16 3.2 21.2 20.4 16 17.6 10.8 20.4 16 3.2Z" fill="currentColor" />
      <path d="M13.4 22.6 16 29l2.6-6.4L16 24.2l-2.6-1.6Z" fill="#E8541A" />
      <circle cx="26.4" cy="11.4" r="2" fill="#E8541A" />
    </svg>
  );
}

function Logo({ item }: { item: WorkItem }) {
  if ("src" in item.logo) {
    return (
      <span className="dq-work-logo grid h-16 w-16 place-items-center overflow-hidden rounded-2xl bg-white p-2">
        <Image src={item.logo.src} alt={`${item.name} logo`} width={56} height={56} className="h-full w-full object-contain" />
      </span>
    );
  }
  return (
    <span className="dq-work-logo inline-flex h-16 min-w-16 items-center gap-1.5 rounded-2xl bg-white px-4 text-dq-navy" role="img" aria-label={`${item.name} logo`}>
      {item.logo.orbit ? <OrbitMark /> : null}
      <span className="dq-serif text-2xl font-semibold tracking-tight">{item.logo.word}</span>
    </span>
  );
}

const Star = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 20 20" aria-hidden className={`h-4 w-4 ${on ? "text-[#E0A526]" : "text-dq-navy/15"}`}><path fill="currentColor" d="M10 1.6 12.6 7l5.9.6-4.4 4 1.3 5.8L10 14.4l-5.4 3 1.3-5.8-4.4-4L7.4 7z" /></svg>
);

/** Products our team designs, builds and runs, as cards with a small link to each live site. A review shows only when the team gave one. */
export function OurWork() {
  return (
    <section id="our-work" className="dq-sec-ivory relative overflow-hidden">
      <div className="relative mx-auto max-w-[84rem] px-5 py-24 md:py-32">
        <Reveal className="mx-auto max-w-3xl text-center">
          <p className="dq-eyebrow text-dq-saffron-hover">Our work, live today</p>
          <h2 className="dq-h2 mt-3 text-dq-navy">Built by the team behind GateIQ.</h2>
          <p className="dq-lead mx-auto mt-4 text-dq-charcoal/80">Our team also designed and launched these learning platforms for some of India&apos;s toughest exams. The same team, with the same care, builds DronaIQ.</p>
        </Reveal>

        <ul className="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-6">
          {WORK.map((w, i) => (
            <Reveal as="li" key={w.key} delay={delay(i)} className={`lg:col-span-2 ${i === 3 ? "lg:col-start-2" : ""}`}>
              <article className={`dq-work dq-work-${w.tone} flex h-full flex-col rounded-[2rem] p-7`}>
                <div className="flex items-start justify-between gap-3">
                  <Logo item={w} />
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/25 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700"><span className="dq-live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" />Live</span>
                </div>
                <h3 className="mt-6 text-2xl font-bold text-dq-navy">{w.name}</h3>
                <p className="dq-eyebrow mt-1 text-dq-saffron-hover">{w.kind}</p>
                <p className="mt-3 flex-1 text-[15px] leading-relaxed text-dq-charcoal/80">{w.summary}</p>
                {w.review ? (
                  <figure className="mt-5 rounded-2xl bg-white/85 p-4">
                    <div className="flex gap-0.5" role="img" aria-label={`Rated ${w.review.rating} out of 5`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} on={n <= w.review!.rating} />)}</div>
                    <blockquote className="dq-serif-i mt-2 text-lg leading-snug text-dq-navy">&ldquo;{w.review.quote}&rdquo;</blockquote>
                    <figcaption className="mt-2 text-xs font-semibold uppercase tracking-[0.12em] text-dq-charcoal/70">{w.review.role}</figcaption>
                  </figure>
                ) : null}
                <a href={w.href} target="_blank" rel="noopener" className="mt-5 inline-flex items-center gap-1.5 self-start text-sm font-semibold text-dq-navy underline decoration-dq-saffron decoration-2 underline-offset-4 hover:text-dq-saffron-hover">
                  Visit {w.hrefLabel}<ArrowUpRight className="h-4 w-4" aria-hidden />
                </a>
              </article>
            </Reveal>
          ))}
        </ul>
        <p className="mx-auto mt-10 max-w-3xl text-center text-xs leading-relaxed text-dq-charcoal/70">GATE IQ, UGC IQ, ISRO IQ, Gyanastra and PARIKSHA are independent exam-preparation products and are not affiliated with the GATE organising institutes, UGC, NTA, ISRO or DRDO.</p>
      </div>
    </section>
  );
}
