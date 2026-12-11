"use client";
import { useState } from "react";
import Link from "@/components/marketing/MLink";
import Image from "next/image";
import { ArrowRight, Bell, CalendarDays, Check, GraduationCap, Phone, Quote } from "lucide-react";

const THEMES = [
  { id: "evergreen-heritage", name: "Evergreen Heritage", line: "Olive green, white and charcoal. Calm, established, scholarly." },
  { id: "royal-oxford", name: "Royal Ivory", line: "Ivory white with fine gold. Elegant and premium." },
  { id: "gurukul-terracotta", name: "Gurukul Amber", line: "Amber yellow on charcoal. Warm and energetic." },
  { id: "linear-slate", name: "Linear Teal", line: "Black and turquoise. Modern, sharp and minimal." },
  { id: "scholar-burgundy", name: "Scholar Royal", line: "Royal blue, saffron, green and cream. Lively and trustworthy." },
] as const;

/** Large live preview: choosing a theme re-themes the miniature school site through data-theme (tokens in styles/themes.css). */
export function InteractiveThemeStage({ dark = true }: { dark?: boolean }) {
  const [id, setId] = useState<(typeof THEMES)[number]["id"]>(THEMES[0].id);
  const cur = THEMES.find((t) => t.id === id) ?? THEMES[0];
  return (
    <div className="grid items-start gap-8 lg:grid-cols-[22rem_1fr]">
      <div>
        <div role="radiogroup" aria-label="School website theme" className="space-y-2.5">
          {THEMES.map((t) => {
            const on = t.id === id;
            return (
              <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => setId(t.id)}
                className={`group flex w-full items-center gap-4 rounded-2xl border p-4 text-left transition-all ${on ? "border-dq-saffron bg-dq-navy text-white shadow-xl" : dark ? "border-white/15 bg-white/5 text-white/85 hover:bg-white/10" : "border-dq-navy/15 bg-white text-dq-navy hover:border-dq-saffron"}`}>
                <span data-theme={t.id} className="flex shrink-0 overflow-hidden rounded-lg ring-1 ring-black/10"><span className="block h-12 w-6 bg-primary" /><span className="block h-12 w-4 bg-accent" /><span className="block h-12 w-4 bg-secondary" /><span className="block h-12 w-4 bg-tint" /></span>
                <span className="min-w-0 flex-1"><span className="font-brand block text-base font-bold">{t.name}</span><span className={`mt-0.5 block text-[13px] leading-snug ${on ? "text-white/75" : dark ? "text-white/60" : "text-dq-charcoal/70"}`}>{t.line}</span></span>
                {on ? <Check className="h-5 w-5 shrink-0 text-dq-gold-soft" /> : null}
              </button>
            );
          })}
        </div>
        <Link href={`/demo?theme=${cur.id}`} className="dq-btn-saffron dq-sheen mt-6 inline-flex items-center gap-2 rounded-lg px-6 py-3">Open the live demo in {cur.name}<ArrowRight className="h-4 w-4" /></Link>
      </div>

      <div className="dq-paper overflow-hidden rounded-2xl">
        <div className="flex items-center gap-2 border-b border-dq-navy/10 bg-dq-ivory px-4 py-3">
          <span className="h-2.5 w-2.5 rounded-full bg-red-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-amber-300/90" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
          <span className="tabular ml-3 flex-1 truncate rounded-md bg-white px-3 py-1 text-xs text-dq-charcoal/70 ring-1 ring-dq-navy/10">dronaiq.in/s/demo-cbse</span>
        </div>
        <div data-theme={id} className="dq-theme-stage bg-bg text-fg">
          <div className="flex items-center justify-between bg-primary px-6 py-3.5 text-on-primary">
            <span className="font-brand flex items-center gap-2 text-sm font-bold"><GraduationCap className="h-4 w-4 text-accent" />Demo CBSE Academy</span>
            <span className="hidden gap-5 text-xs opacity-85 sm:flex"><span>About</span><span>Academics</span><span>Admissions</span><span>Disclosure</span></span>
          </div>
          <div className="relative grid gap-6 overflow-hidden px-6 py-9 md:grid-cols-[1.25fr_1fr] md:px-9 md:py-12">
            <div className="relative z-10">
              <p className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[11px] font-bold text-on-accent"><Bell className="h-3 w-3" />Admissions open</p>
              <h3 className="font-brand mt-4 text-3xl font-bold leading-tight text-primary md:text-[2.5rem]">Where curiosity meets character.</h3>
              <p className="mt-3 max-w-md text-sm leading-relaxed text-muted">A CBSE school with a calm campus, caring teachers and a modern way to stay in touch with every family.</p>
              <div className="mt-5 flex gap-2.5"><span className="rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-on-primary">Apply now</span><span className="rounded-lg border border-line bg-surface px-5 py-2.5 text-sm font-semibold text-primary">Virtual tour</span></div>
            </div>
            <div className="relative hidden place-items-center md:grid">
              <span className="dq-glow-ring absolute inset-[8%] rounded-full" aria-hidden />
              <Image src="/photos/charan.webp" alt="" width={562} height={760} sizes="12rem" className="dq-cutout relative mx-auto h-full max-h-[16rem] w-auto" />
            </div>
          </div>
          <div className="grid gap-3 border-t border-line bg-surface px-6 py-6 sm:grid-cols-3 md:px-9">
            <div className="rounded-xl border border-line p-4"><p className="flex items-center gap-1.5 text-xs font-bold text-primary"><Bell className="h-3.5 w-3.5 text-accent" />Notice board</p><p className="mt-1.5 text-xs leading-relaxed text-muted">PTM on Saturday, 10 AM. Fee window closes on the 15th.</p></div>
            <div className="rounded-xl border border-line p-4"><p className="flex items-center gap-1.5 text-xs font-bold text-primary"><Quote className="h-3.5 w-3.5 text-accent" />Principal&apos;s desk</p><p className="mt-1.5 text-xs leading-relaxed text-muted">&ldquo;Every child arrives with a question worth asking.&rdquo;</p></div>
            <div className="rounded-xl border border-line p-4"><p className="flex items-center gap-1.5 text-xs font-bold text-primary"><CalendarDays className="h-3.5 w-3.5 text-accent" />Upcoming</p><p className="mt-1.5 text-xs leading-relaxed text-muted">Annual day rehearsals begin next week.</p></div>
          </div>
          <div className="flex items-center justify-between bg-primary px-6 py-3 text-on-primary"><span className="flex items-center gap-2 text-xs font-semibold"><Phone className="h-3.5 w-3.5 text-accent" />Call the school office</span><span className="text-[11px] opacity-75">Sample school. Sample content.</span></div>
        </div>
      </div>
    </div>
  );
}
