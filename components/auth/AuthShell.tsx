import type { ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, Languages, MapPin, ShieldCheck, Sparkles } from "lucide-react";

const PROMISES = [
  { icon: MapPin, text: "School records stored in India" },
  { icon: ShieldCheck, text: "Each school's data kept separate" },
  { icon: Languages, text: "English and Hindi, on any phone" },
  { icon: Sparkles, text: "14-day free trial, no card needed" },
];

/**
 * Sign in, sign up and password pages: a glass card with an animated gold border, on a soft rose-and-saffron canvas
 * with slowly drifting light. On wide screens a navy brand panel sits beside the card. Compact, so the main button
 * stays on screen. No inline styles (strict CSP); all motion stops for reduced motion.
 */
export function AuthShell({ title, subtitle, children, footer, wide }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <div className="dq-surface dq-auth-bg relative min-h-dvh overflow-hidden">
      <span className="dq-auth-blob dq-auth-blob-1" aria-hidden />
      <span className="dq-auth-blob dq-auth-blob-2" aria-hidden />
      <span className="dq-auth-blob dq-auth-blob-3" aria-hidden />
      <span className="dq-auth-grid" aria-hidden />

      <div className={`relative mx-auto grid min-h-dvh w-full items-center gap-10 px-5 py-8 md:py-10 ${wide ? "max-w-[76rem] lg:grid-cols-[0.8fr_1.2fr]" : "max-w-[68rem] lg:grid-cols-[1fr_1fr]"}`}>
        <aside className="dq-auth-panel relative hidden overflow-hidden rounded-[2rem] p-10 text-white lg:flex lg:min-h-[34rem] lg:flex-col">
          <Image src="/photos/mandala-gold.jpg" alt="" width={1000} height={2000} className="dq-spin-slow dq-mask-round pointer-events-none absolute -bottom-72 -right-56 w-[34rem] opacity-[0.14] mix-blend-screen" aria-hidden />
          <Link href="/" aria-label="DronaIQ home" className="relative inline-flex items-center gap-3">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/95 shadow-lg"><Image src="/brand/dronaiq-badge.webp" alt="" width={44} height={44} className="rounded-full" /></span>
            <span className="font-brand text-2xl font-bold tracking-tight">Drona<span className="text-dq-saffron">IQ</span></span>
          </Link>
          <p lang="sa" className="dq-sanskrit relative mt-12 text-3xl leading-snug text-dq-gold-soft">सा विद्या या विमुक्तये।</p>
          <p className="dq-serif-i relative mt-2 text-xl text-white/80">&ldquo;True knowledge is that which liberates.&rdquo;</p>
          <p className="relative mt-1 text-xs uppercase tracking-[0.16em] text-white/45">Vishnu Purana 1.19.41</p>
          <p className="relative mt-8 max-w-sm text-[15px] leading-relaxed text-white/75">The school operating system for Indian K-12 schools: your website, admissions, fees, portals and school AI, on one secure foundation.</p>
          <ul className="relative mt-auto grid gap-3 pt-10">
            {PROMISES.map(({ icon: I, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-white/85"><span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-dq-gold-soft"><I className="h-4 w-4" aria-hidden /></span>{text}</li>
            ))}
          </ul>
        </aside>

        <main id="main" className={`relative mx-auto w-full ${wide ? "max-w-[40rem]" : "max-w-[27rem]"}`}>
          <div className="dq-auth-frame rounded-[2rem] p-[1.5px]">
            <div className="dq-auth-card rounded-[calc(2rem-1.5px)] px-6 pb-7 pt-7 sm:px-8">
              <div className="flex items-center gap-4">
                <Link href="/" aria-label="DronaIQ home" className="dq-auth-logo grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white">
                  <Image src="/brand/dronaiq-badge.webp" alt="" width={44} height={44} className="rounded-full" priority />
                </Link>
                <div className="min-w-0">
                  <h1 className="font-brand text-[1.75rem] font-extrabold leading-tight tracking-tight text-dq-navy">{title}</h1>
                  {subtitle ? <p className="mt-0.5 text-sm leading-snug text-dq-charcoal/70">{subtitle}</p> : null}
                </div>
              </div>
              <div className="dq-auth-rule mt-5" aria-hidden />
              <div className="mt-5">{children}</div>
              {footer ? <div className="mt-6 text-center text-sm text-dq-charcoal/75">{footer}</div> : null}
            </div>
          </div>
          <div className="mt-5 flex items-center justify-between px-2 text-xs text-dq-charcoal/60">
            <Link href="/" className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-dq-navy"><ArrowLeft className="h-3.5 w-3.5" />Back to DronaIQ</Link>
            <span className="font-semibold uppercase tracking-[0.18em]">Intelligence on mission</span>
          </div>
        </main>
      </div>
    </div>
  );
}
