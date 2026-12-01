import { createElement, type ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { icon } from "@/components/marketing/icons";
import { Reveal } from "@/components/marketing/Reveal";
import type { IconCard } from "@/lib/marketing/catalog";

const delay = (i: number) => ((i % 4) + 1) as 1 | 2 | 3 | 4;

/** Headline numbers under a hero: large value, short label. */
export function FactStrip({ facts }: { facts: { value: string; label: string }[] }) {
  return (
    <section aria-label="At a glance" className="border-b border-dq-line bg-white">
      <dl className="mx-auto grid max-w-[84rem] grid-cols-2 gap-px px-5 md:grid-cols-4">
        {facts.map((f, i) => (
          <Reveal key={f.label} delay={delay(i)} className="px-2 py-7 text-center md:px-6">
            <dt className="sr-only">{f.label}</dt>
            <dd>
              <span className="block font-display text-3xl font-bold text-dq-navy md:text-4xl">{f.value}</span>
              <span className="mt-1 block text-sm text-dq-charcoal/70">{f.label}</span>
            </dd>
          </Reveal>
        ))}
      </dl>
    </section>
  );
}

/** A grid of icon cards. */
export function IconCards({ items, cols = 3 }: { items: IconCard[]; cols?: 2 | 3 | 4 }) {
  const grid = cols === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : cols === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3";
  return (
    <ul className={`grid gap-5 ${grid}`}>
      {items.map((c, i) => (
        <Reveal as="li" key={c.title} delay={delay(i)} className="dq-glass-light rounded-3xl p-6">
          <span className="grid h-12 w-12 place-items-center rounded-2xl bg-dq-navy text-white shadow-[0_10px_24px_-12px_rgba(27,43,107,0.7)]">
            {createElement(icon(c.icon), { className: "h-6 w-6", "aria-hidden": true })}
          </span>
          <h3 className="mt-4 text-lg font-bold text-dq-navy">{c.title}</h3>
          <p className="mt-2 text-[15px] leading-relaxed text-dq-charcoal/80">{c.text}</p>
        </Reveal>
      ))}
    </ul>
  );
}

/**
 * A process drawn as connected steps: a numbered icon per step joined by a line that fills in saffron as the flow scrolls into view.
 * Horizontal from tablet width, vertical on phones. Pure CSS animation (dq-flow in styles/dq-marketing.css), off for reduced motion.
 */
const FLOW_COLS: Record<number, string> = { 2: "md:grid-cols-2", 3: "md:grid-cols-3", 4: "md:grid-cols-4", 5: "md:grid-cols-5", 6: "md:grid-cols-6" };
export function FlowSteps({ steps }: { steps: IconCard[] }) {
  return (
    <Reveal as="ol" className={`dq-flow grid gap-6 md:gap-4 ${FLOW_COLS[steps.length] ?? "md:grid-cols-4"}`}>
      {steps.map((s, i) => (
        <li key={s.title} className="dq-flow-step relative flex gap-4 md:flex-col md:items-center md:text-center">
          <span className="dq-flow-dot relative z-10 grid h-14 w-14 shrink-0 place-items-center rounded-full border-2 border-dq-saffron bg-white text-dq-navy shadow-md">
            {createElement(icon(s.icon), { className: "h-6 w-6", "aria-hidden": true })}
            <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-dq-saffron text-xs font-bold text-white">{i + 1}</span>
          </span>
          <div className="md:mt-4 md:px-2">
            <h3 className="font-bold text-dq-navy">{s.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-dq-charcoal/75">{s.text}</p>
          </div>
        </li>
      ))}
    </Reveal>
  );
}

/** A numbered content section: title and icon on the left, text and checked bullets on the right. */
export function NumberedSection({ n, h, p, iconKey, bullets, tone }: { n: number; h: string; p: string[]; iconKey?: string; bullets?: string[]; tone: "white" | "ivory" }) {
  return (
    <section className={tone === "ivory" ? "bg-dq-ivory" : "bg-white"}>
      <div className="mx-auto grid max-w-[84rem] gap-8 px-5 py-14 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] md:gap-14 md:py-20">
        <Reveal className="md:sticky md:top-28 md:self-start">
          <div className="flex items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-dq-saffron/10 text-dq-saffron-hover">
              {createElement(icon(iconKey ?? "Sparkles"), { className: "h-5 w-5", "aria-hidden": true })}
            </span>
            <span className="dq-eyebrow text-dq-saffron-hover">{String(n).padStart(2, "0")}</span>
          </div>
          <h2 className="dq-h2 mt-4 text-dq-navy">{h}</h2>
        </Reveal>
        <Reveal delay={1} className="space-y-4 text-[17px] leading-relaxed text-dq-charcoal/85">
          {p.map((t) => <p key={t}>{t}</p>)}
          {bullets?.length ? (
            <ul className="mt-2 grid gap-3 sm:grid-cols-2">
              {bullets.map((b) => (
                <li key={b} className="flex gap-2.5 rounded-2xl border border-dq-line bg-white/70 p-3.5 text-[15px] text-dq-navy">
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-dq-saffron" aria-hidden />{b}
                </li>
              ))}
            </ul>
          ) : null}
        </Reveal>
      </div>
    </section>
  );
}

/** A titled band used for highlights and flows. */
export function Band({ tone, eyebrow, title, intro, children }: { tone: "white" | "ivory"; eyebrow?: string; title: string; intro?: string; children: ReactNode }) {
  return (
    <section className={tone === "ivory" ? "bg-dq-ivory" : "bg-white"}>
      <div className="mx-auto max-w-[84rem] px-5 py-14 md:py-20">
        <Reveal className="max-w-3xl">
          {eyebrow ? <p className="dq-eyebrow text-dq-saffron-hover">{eyebrow}</p> : null}
          <h2 className="dq-h2 mt-2 text-dq-navy">{title}</h2>
          {intro ? <p className="dq-lead mt-3 text-dq-charcoal/80">{intro}</p> : null}
        </Reveal>
        <div className="mt-10">{children}</div>
      </div>
    </section>
  );
}
