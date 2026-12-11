import { createElement, type ReactNode } from "react";
import Link from "@/components/marketing/MLink";
import { ArrowRight, ChevronRight, Info } from "lucide-react";
import { icon } from "@/components/marketing/icons";
import { StatusBadge } from "@/components/marketing/StatusBadge";
import { Reveal } from "@/components/marketing/Reveal";
import { InlineDemoForm } from "@/components/marketing/InlineDemoForm";
import type { Status } from "@/lib/marketing/catalog";

export function Breadcrumbs({ trail }: { trail: { label: string; href?: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="text-xs text-white/65">
      <ol className="flex flex-wrap items-center gap-1.5">
        <li><Link href="/" className="hover:text-white">Home</Link></li>
        {trail.map((t) => (
          <li key={t.label} className="flex items-center gap-1.5"><ChevronRight className="h-3 w-3" aria-hidden />{t.href ? <Link href={t.href} className="hover:text-white">{t.label}</Link> : <span className="text-white" aria-current="page">{t.label}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

export function Hero({ trail, title, tagline, iconKey, status, aside, actions }: {
  trail: { label: string; href?: string }[]; title: string; tagline: string; iconKey: string; status?: Status; aside?: ReactNode; actions?: ReactNode;
}) {
  return (
    <section className="dq-hero-bg relative overflow-hidden text-white">
      <div className="dq-jaali" aria-hidden />
      <div className="dq-orb dq-orb-blue dq-orb-lg -right-32 -top-40" aria-hidden />
      <div className="relative mx-auto grid max-w-[84rem] items-center gap-10 px-5 py-16 md:py-24 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="dq-rise">
          <Breadcrumbs trail={trail} />
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <span className="grid h-12 w-12 place-items-center rounded-xl bg-dq-saffron text-dq-navy">{createElement(icon(iconKey), { className: "h-6 w-6" })}</span>
            {status ? <StatusBadge status={status} /> : null}
          </div>
          <h1 className="dq-display mt-5">{title}</h1>
          <p className="dq-lead mt-4 text-white/80">{tagline}</p>
          {actions ? <div className="mt-7 flex flex-wrap gap-3">{actions}</div> : null}
        </div>
        {aside}
      </div>
      <div className="dq-tricolor" />
    </section>
  );
}

export function Section({ tone = "white", eyebrow, title, children }: { tone?: "white" | "ivory"; eyebrow?: string; title: string; children: ReactNode }) {
  return (
    <section className={tone === "ivory" ? "bg-dq-ivory" : "bg-white"}>
      <div className="mx-auto max-w-[84rem] px-5 py-14 md:py-20">
        <Reveal>{eyebrow ? <p className="dq-eyebrow text-dq-saffron-hover">{eyebrow}</p> : null}<h2 className="dq-h2 mt-2 max-w-3xl text-dq-navy">{title}</h2></Reveal>
        <div className="mt-8">{children}</div>
      </div>
    </section>
  );
}

export function SampleCard({ title, kpis, status }: { title: string; kpis: [string, string][]; status?: Status }) {
  const real = status === "available" || status === "addon";
  return (
    <div className="dq-glass-dark dq-sheen rounded-2xl p-5 text-white" aria-label={`${title}, illustrative`}>
      <div className="flex items-center justify-between gap-2">
        <p className="font-brand text-sm font-semibold">{title}</p>
        <span className="dq-chip-sample"><Info className="h-3 w-3" />{real ? "Sample data" : "Illustrative"}</span>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-3">
        {kpis.map(([v, l]) => (<div key={l} className="rounded-xl border border-white/10 bg-white/5 px-3 py-3"><p className="tabular font-brand text-xl font-bold">{v}</p><p className="mt-0.5 text-[11px] text-white/65">{l}</p></div>))}
      </div>
      <p className="mt-4 text-[11px] text-white/55">{real ? "Figures shown are sample data, not a real school." : "A preview of the intended scope. This capability is not yet available."}</p>
    </div>
  );
}

export function Grid({ items, cols = 4 }: { items: [string, string][]; cols?: 2 | 3 | 4 }) {
  const c = cols === 2 ? "sm:grid-cols-2" : cols === 3 ? "sm:grid-cols-2 lg:grid-cols-3" : "sm:grid-cols-2 lg:grid-cols-4";
  return (
    <ul className={`grid gap-4 ${c}`}>
      {items.map(([t, d], i) => (
        <Reveal as="li" key={t} delay={((i % 4) + 1) as 1 | 2 | 3 | 4} className="dq-glass-light dq-sheen rounded-2xl p-5">
          <h3 className="text-base font-bold text-dq-navy">{t}</h3><p className="mt-1.5 text-sm text-dq-navy/70">{d}</p>
        </Reveal>
      ))}
    </ul>
  );
}

export function Steps({ steps }: { steps: string[] }) {
  return (
    <ol className="grid gap-3 md:grid-cols-4">
      {steps.map((s, i) => (
        <li key={s} className="dq-glass-light flex items-start gap-3 rounded-2xl p-4">
          <span className="tabular grid h-7 w-7 shrink-0 place-items-center rounded-full bg-dq-navy text-xs font-bold text-white">{i + 1}</span>
          <span className="text-sm text-dq-navy">{s}</span>
        </li>
      ))}
    </ol>
  );
}

export function StatusNotice({ status }: { status: Status }) {
  if (status === "available") return null;
  const msg = status === "addon"
    ? "This is an optional add-on. It is billed separately from the base plan."
    : status === "in_development"
      ? "This module is in development and is not yet available to schools. What follows is the intended scope and may change."
      : "This module is planned. It has no release date and is not available to schools. What follows is the intended scope and may change.";
  return (
    <div role="note" className="border-b border-dq-line bg-dq-ivory">
      <div className="mx-auto flex max-w-[84rem] items-start gap-3 px-5 py-4 text-sm text-dq-navy"><StatusBadge status={status} /><p>{msg}</p></div>
    </div>
  );
}

export function FaqList({ faqs }: { faqs: { q: string; a: string }[] }) {
  return (
    <div className="max-w-3xl space-y-3">
      {faqs.map((f) => (
        <details key={f.q} className="dq-faq dq-glass-light rounded-xl px-5 py-4">
          <summary className="flex items-center justify-between gap-4 font-semibold text-dq-navy">{f.q}<ChevronRight className="dq-faq-icon h-4 w-4 shrink-0 rotate-90 text-dq-saffron-hover" /></summary>
          <p className="mt-3 text-sm text-dq-navy/70">{f.a}</p>
        </details>
      ))}
    </div>
  );
}

export function WalkthroughCta({ heading = "Book a walkthrough" }: { heading?: string }) {
  return (
    <section className="dq-band-bg relative overflow-hidden text-white">
      <div className="dq-orb dq-orb-saffron dq-orb-md -right-24 -top-24" aria-hidden />
      <div className="relative mx-auto max-w-[84rem] px-5 py-14 md:py-20">
        <div className="grid items-center gap-8 lg:grid-cols-[1fr_1fr]">
          <div><h2 className="text-2xl font-bold md:text-4xl">{heading}</h2><p className="mt-3 max-w-md text-white/70">See DronaIQ with your school&apos;s name on it. We reply in Hindi or English.</p>
            <div className="mt-6 flex flex-wrap gap-3"><Link href="/signup" className="dq-btn-saffron dq-sheen inline-flex items-center gap-2 rounded-lg px-6 py-3">Start Free Trial<ArrowRight className="h-4 w-4" /></Link><Link href="/demo" className="dq-btn-ghost inline-flex items-center rounded-lg px-6 py-3 font-semibold">Explore Live Demo</Link></div></div>
          <InlineDemoForm />
        </div>
      </div>
    </section>
  );
}
