"use client";

import Link from "@/components/marketing/MLink";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { OFFER_ENDS, OFFER_LOCK_YEARS, PLANS, offerPercent, rupees } from "@/lib/plans/catalog";

const SEEN_KEY = "dq_offer_seen";
const DAY_MS = 24 * 60 * 60 * 1000;
const DELAY_MS = 9000;
/** Pages where the popup would get in the way: the plans themselves, forms, and help. */
const QUIET = /^\/(pricing|signup|login|forgot-password|reset-password|invite|onboarding|faq|company\/contact)(\/|$)/;
const TIERS = [PLANS.scholar_pro, PLANS.growth, PLANS.foundation].filter((p) => offerPercent(p) > 0);
const endsOn = new Date(`${OFFER_ENDS}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

/**
 * The launch-offer popup on dronaiq.in: once a day per visitor, after a few seconds on a page, never on the pricing page or a form.
 * The parent only mounts it while the offer runs. Escape, the close button or a tap outside closes it; focus returns where it was.
 */
export function OfferPopup() {
  const path = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const backTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (QUIET.test(path)) return;
    let seen = 0;
    try { seen = Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { /* storage can be blocked */ }
    if (Date.now() - seen < DAY_MS) return;
    const t = setTimeout(() => {
      backTo.current = document.activeElement as HTMLElement | null;
      setOpen(true);
      try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch { /* storage can be blocked */ }
    }, DELAY_MS);
    return () => clearTimeout(t);
  }, [path]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); backTo.current?.focus?.(); };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-dq-navy-2/55 p-3 backdrop-blur-[2px] sm:items-center" onClick={() => setOpen(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="dq-offer-title" className="w-full max-w-md overflow-hidden rounded-3xl bg-dq-ivory shadow-2xl ring-1 ring-white/40" onClick={(e) => e.stopPropagation()}>
        <div className="dq-offer-strip relative px-6 pb-6 pt-5 text-white">
          <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="Close" className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-white/15 hover:bg-white/25">
            <X className="h-4 w-4" aria-hidden />
          </button>
          <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.16em] text-dq-gold-soft"><Sparkles className="h-3.5 w-3.5" aria-hidden />Launch offer</p>
          <h2 id="dq-offer-title" className="mt-2 font-display text-2xl font-bold leading-tight">Up to {offerPercent(PLANS.scholar_pro)}% off for the new session</h2>
          <p className="mt-1 text-sm text-white/80">Annual plans signed by {endsOn}, price locked for {OFFER_LOCK_YEARS} years.</p>
        </div>
        <ul className="space-y-2 px-6 pt-5">
          {TIERS.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 rounded-2xl border border-dq-line bg-white px-4 py-3">
              <div>
                <p className="font-bold text-dq-navy">{p.name}</p>
                <p className="text-xs text-dq-charcoal/70">Up to {p.maxStudents?.toLocaleString("en-IN")} students</p>
              </div>
              <div className="text-right">
                <span className="rounded-full bg-dq-saffron px-2 py-0.5 text-xs font-bold text-white">{offerPercent(p)}% off</span>
                <p className="mt-1 text-sm font-bold text-dq-navy">{rupees(p.offerYearly!)}<span className="font-medium text-dq-charcoal/70"> / yr</span></p>
              </div>
            </li>
          ))}
        </ul>
        <div className="grid grid-cols-2 gap-2 px-6 pb-6 pt-5">
          <Link href="/pricing" onClick={() => setOpen(false)} className="rounded-xl bg-dq-saffron px-4 py-2.5 text-center text-sm font-bold text-white hover:bg-dq-saffron-hover">See plans</Link>
          <Link href="/signup" onClick={() => setOpen(false)} className="rounded-xl border border-dq-line bg-white px-4 py-2.5 text-center text-sm font-bold text-dq-navy hover:border-dq-saffron">Free 14-day trial</Link>
        </div>
      </div>
    </div>
  );
}
