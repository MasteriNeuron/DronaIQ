import Image from "next/image";
import { ArrowUpRight, CheckCircle2, Hammer } from "lucide-react";
import { Reveal } from "@/components/marketing/Reveal";
import { WORK, WORK_TOTALS, type WorkItem } from "@/lib/marketing/work";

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

/** Platforms our team designs, builds and runs, each with what we built, its live numbers and a link to the running site. */
export function OurWork() {
  return (
    <section id="our-work" className="dq-sec-ivory relative overflow-hidden">
      <div className="relative mx-auto max-w-[84rem] px-5 py-24 md:py-32">
        <Reveal className="grid items-end gap-6 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="dq-eyebrow text-dq-saffron-hover">Our work, live today</p>
            <h2 className="dq-h2 mt-3 text-dq-navy">Built by the team behind GateIQ.</h2>
          </div>
          <p className="dq-lead text-dq-charcoal/80">Our engineers also design, build and run the GateIQ family of exam platforms. The same care for evidence, speed and data safety goes into every DronaIQ school. Open any of them and see the work for yourself.</p>
        </Reveal>

        <dl className="mt-12 grid grid-cols-2 gap-3 md:grid-cols-4">
          {WORK_TOTALS.map((t, i) => (
            <Reveal key={t.label} delay={delay(i)} className="rounded-2xl border border-dq-line bg-white px-5 py-5 text-center shadow-sm">
              <dt className="sr-only">{t.label}</dt>
              <dd>
                <span className="block font-display text-3xl font-bold text-dq-navy md:text-4xl">{t.value}</span>
                <span className="mt-1 block text-sm text-dq-charcoal/70">{t.label}</span>
              </dd>
            </Reveal>
          ))}
        </dl>

        <ul className="mt-10 grid gap-6">
          {WORK.map((w) => (
            <Reveal as="li" key={w.key} className={`dq-work dq-work-${w.tone} rounded-[2rem] p-5 md:p-7`}>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.15fr)_minmax(0,0.8fr)]">
                <div className="flex flex-col">
                  <div className="flex items-center gap-3">
                    <Logo item={w} />
                    <span className="dq-live inline-flex items-center gap-1.5 rounded-full border border-emerald-600/25 bg-white px-2.5 py-1 text-xs font-semibold text-emerald-700"><span className="dq-live-dot h-1.5 w-1.5 rounded-full bg-emerald-500" />Live</span>
                  </div>
                  <h3 className="mt-5 text-2xl font-bold text-dq-navy">{w.name}</h3>
                  <p className="dq-eyebrow mt-1 text-dq-saffron-hover">{w.kind}</p>
                  <p className="mt-3 text-[15px] leading-relaxed text-dq-charcoal/80">{w.summary}</p>
                </div>

                <div className="rounded-3xl border border-white/80 bg-white/90 p-5 shadow-[0_18px_40px_-28px_rgba(27,43,107,0.45)] md:p-6">
                  <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.12em] text-dq-navy/70"><Hammer className="h-4 w-4 text-dq-saffron" aria-hidden />What we built</p>
                  <ul className="mt-4 grid gap-2.5 sm:grid-cols-2">
                    {w.built.map((b) => (
                      <li key={b} className="flex gap-2 text-[15px] leading-snug text-dq-navy"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-dq-saffron" aria-hidden />{b}</li>
                    ))}
                  </ul>
                  <a href={w.href} target="_blank" rel="noopener" className="dq-btn-saffron dq-sheen mt-6 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm">
                    Visit {w.hrefLabel}<ArrowUpRight className="h-4 w-4" aria-hidden />
                  </a>
                </div>

                <dl className="grid gap-2.5 rounded-3xl border border-white/80 bg-white/90 p-5 shadow-[0_18px_40px_-28px_rgba(27,43,107,0.45)]">
                  {w.facts.map((f) => (
                    <div key={f.label} className="border-b border-dq-line pb-2.5 last:border-0 last:pb-0">
                      <dt className="sr-only">{f.label}</dt>
                      <dd><span className="block font-display text-2xl font-bold text-dq-navy">{f.value}</span><span className="text-sm text-dq-charcoal/70">{f.label}</span></dd>
                    </div>
                  ))}
                </dl>
              </div>
            </Reveal>
          ))}
        </ul>
        <p className="mt-8 max-w-4xl text-xs leading-relaxed text-dq-charcoal/60">Figures are taken from the live sites. GATE IQ, UGC IQ, ISRO IQ, Gyanastra and PARIKSHA are independent exam-preparation products and are not affiliated with the GATE organising institutes, UGC, NTA, ISRO or DRDO.</p>
      </div>
    </section>
  );
}
