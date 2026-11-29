import type { ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft } from "lucide-react";

/**
 * Sign in, sign up and password pages: one calm, centred card on a soft ivory canvas with raised (neumorphic) surfaces.
 * Palette: ivory + navy type + orange action + gold hairline. No inline styles (strict CSP).
 */
export function AuthShell({ title, subtitle, children, footer, wide }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <div className="dq-surface dq-neu-bg relative grid min-h-dvh place-items-center overflow-x-hidden px-5 py-12">
      <span className="dq-neu-orb dq-neu-orb-tl" aria-hidden />
      <span className="dq-neu-orb dq-neu-orb-r" aria-hidden />
      <span className="dq-neu-orb dq-neu-orb-bl" aria-hidden />
      <main id="main" className={`relative mx-auto w-full ${wide ? "max-w-[38rem]" : "max-w-[26rem]"}`}>
        <Link href="/" aria-label="DronaIQ home" className="dq-neu-tile mx-auto grid h-28 w-28 place-items-center">
          <Image src="/brand/dronaiq-badge.webp" alt="" width={76} height={76} className="rounded-full" priority />
        </Link>
        <h1 className="font-brand mt-9 text-center text-[2.4rem] font-extrabold leading-tight tracking-tight text-dq-navy">{title}</h1>
        {subtitle ? <p className="mx-auto mt-2 max-w-sm text-center text-[15px] leading-relaxed text-dq-charcoal/70">{subtitle}</p> : null}
        <div className="mt-9">{children}</div>
        {footer ? <div className="mt-8 text-center text-[15px] text-dq-charcoal/75">{footer}</div> : null}
        <div className="mt-10 flex items-center justify-between text-xs text-dq-charcoal/55">
          <Link href="/" className="inline-flex items-center gap-1.5 font-medium transition-colors hover:text-dq-navy"><ArrowLeft className="h-3.5 w-3.5" />Back to DronaIQ</Link>
          <span className="font-semibold uppercase tracking-[0.18em]">Intelligence on mission</span>
        </div>
      </main>
    </div>
  );
}
