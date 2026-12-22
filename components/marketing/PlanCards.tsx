import Link from "@/components/marketing/MLink";
import { Check, MessageCircle } from "lucide-react";
import { OFFER_ENDS, OFFER_LOCK_YEARS, PLAN_IDS, PLANS, offerPercent, rupees, type Plan } from "@/lib/plans/catalog";
import { waLink } from "@/lib/marketing/site";

const endsOn = new Date(`${OFFER_ENDS}T00:00:00+05:30`).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

function PriceBlock({ plan, offer }: { plan: Plan; offer: boolean }) {
  if (plan.offerYearly === null || plan.standardYearly === null) return <p className="mt-5 font-display text-3xl font-bold text-dq-navy">Quoted</p>;
  const pct = offerPercent(plan);
  const shown = offer ? plan.offerYearly : plan.standardYearly;
  return (
    <div className="mt-5">
      {offer && pct > 0 ? (
        <p className="flex items-center gap-2 text-sm">
          <span className="text-dq-charcoal/70 line-through">{rupees(plan.standardYearly)}</span>
          <span className="rounded-full bg-dq-saffron px-2 py-0.5 text-xs font-bold text-white">{pct}% off</span>
        </p>
      ) : null}
      <p className="mt-1 font-display text-3xl font-bold text-dq-navy">
        {rupees(shown)}<span className="text-base font-semibold text-dq-charcoal/70"> / year</span>
      </p>
      <p className="mt-1 text-xs text-dq-charcoal/70">≈ {rupees(Math.round(shown / 12))} a month, billed yearly</p>
    </div>
  );
}

/**
 * The public plan cards. The struck-out figure is the real standard price (charged from 1 April 2027, and for any billing that is not
 * annual upfront); the launch offer is a real, dated discount for annual upfront payment, locked for two years.
 */
export function PlanCards({ offer }: { offer: boolean }) {
  const ids = PLAN_IDS.filter((id) => id !== "enterprise");
  return (
    <div>
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {ids.map((id) => {
          const plan = PLANS[id];
          const popular = id === "growth";
          return (
            <section key={id} aria-labelledby={`plan-${id}`} className={`relative flex flex-col rounded-3xl border bg-white p-6 shadow-sm ${popular ? "border-dq-saffron ring-2 ring-dq-saffron/30" : "border-dq-line"}`}>
              {popular ? <span className="absolute -top-3 left-6 rounded-full bg-dq-navy px-3 py-1 text-xs font-bold text-white">Most schools choose</span> : null}
              <h2 id={`plan-${id}`} className="font-display text-xl font-bold text-dq-navy">{plan.name}</h2>
              <p className="mt-1 text-sm text-dq-charcoal/70">{plan.maxStudents ? `Up to ${plan.maxStudents.toLocaleString("en-IN")} students` : "Any size · website only"}</p>
              <PriceBlock plan={plan} offer={offer} />
              <p className="mt-4 text-sm text-dq-charcoal/80">{plan.tagline}</p>
              <ul className="mt-4 flex-1 space-y-2 text-sm text-dq-navy">
                {plan.highlights.map((h) => (
                  <li key={h} className="flex gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-dq-saffron" aria-hidden />{h}</li>
                ))}
              </ul>
              <div className="mt-6 grid gap-2">
                <Link href="/signup" className={`rounded-xl px-4 py-2.5 text-center text-sm font-bold ${popular ? "bg-dq-saffron text-white hover:bg-dq-saffron-hover" : "bg-dq-navy text-white hover:bg-dq-navy-2"}`}>Start 14-day free trial</Link>
                <a href={waLink(`Hello DronaIQ, we are interested in the ${plan.name} plan.`)} rel="noopener" className="flex items-center justify-center gap-1.5 rounded-xl border border-dq-line px-4 py-2.5 text-sm font-semibold text-dq-navy hover:border-dq-saffron">
                  <MessageCircle className="h-4 w-4" aria-hidden />Talk to us
                </a>
              </div>
            </section>
          );
        })}
      </div>
      <p className="mt-5 text-sm text-dq-charcoal/70">
        {offer
          ? `Launch offer: the discounted price is for annual upfront payment on plans signed by ${endsOn}, and stays the same for your first ${OFFER_LOCK_YEARS} years. The struck-out figure is our standard price from 1 April 2027 and for quarterly billing.`
          : "Prices are per school, per year, for annual upfront payment."}{" "}
        Prices are in rupees and exclude GST where applicable. Above 2,200 students or for several campuses, <Link href="/company/contact" className="font-semibold text-dq-navy underline underline-offset-2">ask for an Enterprise quote</Link>.
      </p>
    </div>
  );
}
