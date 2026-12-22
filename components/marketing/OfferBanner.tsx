import Link from "@/components/marketing/MLink";
import { Sparkles } from "lucide-react";
import { OFFER_ENDS, OFFER_LOCK_YEARS, PLANS, offerActive, offerPercent } from "@/lib/plans/catalog";

const endsOn = new Date(`${OFFER_ENDS}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** The launch-offer strip above the marketing header. It shows only while the offer runs and states its real terms. */
export function OfferBanner() {
  if (!offerActive()) return null;
  const tiers = [PLANS.scholar_pro, PLANS.growth, PLANS.foundation].filter((p) => offerPercent(p) > 0);
  return (
    <aside aria-label="Launch offer" className="dq-offer-strip text-white">
      <div className="mx-auto flex max-w-[84rem] flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-2 text-center text-[13px] font-medium sm:text-sm">
        <Sparkles className="h-4 w-4 shrink-0 text-dq-gold-soft" aria-hidden />
        <span>
          <strong className="font-bold">Launch offer:</strong>{" "}
          {tiers.map((p, i) => <span key={p.id}>{i ? ", " : ""}<strong className="font-bold">{offerPercent(p)}% off</strong> {p.name}</span>)}
          <span className="hidden sm:inline"> · annual plans, price locked {OFFER_LOCK_YEARS} years · ends {endsOn}</span>
        </span>
        <Link href="/pricing" className="rounded-full bg-white/15 px-3 py-0.5 font-semibold underline-offset-2 hover:bg-white/25">See plans</Link>
      </div>
    </aside>
  );
}
