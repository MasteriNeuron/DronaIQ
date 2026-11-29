import type { Metadata } from "next";
import Link from "next/link";
import { getPublicBillingCatalogue } from "@/lib/modules/billing/public";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Explore DronaIQ school platform subscription plans and billing options.",
  alternates: { canonical: "/pricing" },
};

const inr = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);

export default async function PricingPage() {
  const [catalogue, session] = await Promise.all([getPublicBillingCatalogue(), getServerPortalSession()]);
  const canManage = Boolean(session && sessionCan(session, "billing:manage"));
  const plans = catalogue.plans;
  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <h1 className="font-display drona-navy text-4xl font-semibold">Pricing that scales with your school</h1>
      {!catalogue.billing_ready || plans.length === 0 ? (
        <p className="mt-6 max-w-2xl rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-950">Contact sales / Billing setup in progress. DronaIQ will publish plan prices and checkout when supplier and billing configuration are complete.</p>
      ) : (
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {plans.map((plan) => (
            <section key={plan.plan_key} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
              <h2 className="text-xl font-semibold text-slate-900">{plan.name}</h2>
              <p className="mt-2 text-sm text-slate-600">{plan.description}</p>
              {plan.prices.length ? (
                <ul className="mt-5 space-y-2 text-sm text-slate-800">
                  {plan.prices.map((price) => {
                    const gst = Math.floor((price.taxable_paise * catalogue.gst_bps + 5000) / 10000);
                    return <li key={price.interval} className="flex justify-between gap-3"><span>{price.interval === "annual" ? "Annual" : "Monthly"}</span><span className="text-right tabular-nums">{catalogue.gst_bps > 0 ? `${inr(price.taxable_paise)} + GST ${inr(gst)} = ${inr(price.taxable_paise + gst)}` : `${inr(price.taxable_paise)} total`}</span></li>;
                  })}
                </ul>
              ) : <p className="mt-5 text-sm font-medium text-slate-700">Contact sales</p>}
              {plan.prices.length ? (
                canManage ? <Link className="mt-6 inline-flex rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white" href="/portal/principal/billing">Continue to DronaIQ checkout</Link>
                  : session ? <p className="mt-6 text-sm text-slate-600">Ask your school Principal or Super Admin to manage the subscription.</p>
                    : <Link className="mt-6 inline-flex rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white" href="/login?next=%2Fportal%2Fprincipal%2Fbilling">Sign in to continue</Link>
              ) : <p className="mt-6 text-sm text-slate-600">This plan is not priced for online checkout.</p>}
            </section>
          ))}
        </div>
      )}
    </main>
  );
}
