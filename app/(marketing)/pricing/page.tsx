import type { Metadata } from "next";
import Link from "@/components/marketing/MLink";
import { ChevronRight } from "lucide-react";
import { getPublicBillingCatalogue } from "@/lib/modules/billing/public";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { PlanCards } from "@/components/marketing/PlanCards";
import { EXTRAS, offerActive } from "@/lib/plans/catalog";
import { buildSoftwareApplicationSchema } from "@/lib/seo/schema";
import { TRIAL_DAYS } from "@/lib/marketing/catalog";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/pricing",
  title: "School ERP Pricing India: Plans from ₹6,999/year",
  description: "DronaIQ plans for Indian schools: Website + Admissions ₹6,999/yr, full ERP from ₹35,999/yr, AI and intelligence in Growth and Scholar Pro. 14-day free trial.",
  image: "default",
});

const inr = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);

export default async function PricingPage() {
  const [catalogue, session] = await Promise.all([getPublicBillingCatalogue(), getServerPortalSession()]);
  const canManage = Boolean(session && sessionCan(session, "billing:manage"));
  const plans = catalogue.plans;
  const offer = offerActive();
  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <JsonLdScript
        data={[
          buildBreadcrumbListSchema([
            { name: "Home", path: "/" },
            { name: "Pricing", path: "/pricing" },
          ]),
          buildSoftwareApplicationSchema({ name: "DronaIQ School Operating System", description: "School ERP, school website and role portals for Indian K-12 schools, with annual plans by school size.", path: "/pricing", withOffer: true }),
        ]}
      />
      <nav aria-label="Breadcrumb" className="mb-4 text-xs text-dq-charcoal/70">
        <ol className="flex items-center gap-1.5">
          <li><Link href="/" className="hover:text-dq-navy hover:underline">Home</Link></li>
          <li className="flex items-center gap-1.5"><ChevronRight className="h-3 w-3" aria-hidden /><span className="font-semibold text-dq-navy" aria-current="page">Pricing</span></li>
        </ol>
      </nav>
      <h1 className="font-display drona-navy text-4xl font-semibold">Plans for every school size</h1>
      {!catalogue.billing_ready || plans.length === 0 ? (
        <div className="mt-6 space-y-10">
          <p className="max-w-3xl text-lg text-dq-charcoal/75">One annual price per school, by size. Every plan includes the one before it, and every school starts with a {TRIAL_DAYS}-day free trial of Growth, no card needed.</p>
          <PlanCards offer={offer} />
          <section aria-labelledby="extras">
            <h2 id="extras" className="font-display text-2xl font-bold text-dq-navy">Extras</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {EXTRAS.map((x) => (
                <div key={x.id} className="rounded-2xl border border-dq-line bg-white p-5">
                  <p className="font-bold text-dq-navy">{x.name}</p>
                  <p className="mt-1 text-sm font-semibold text-dq-saffron-hover">{x.price}</p>
                  <p className="mt-2 text-sm text-dq-charcoal/75">{x.note}</p>
                </div>
              ))}
            </div>
          </section>
          <div className="grid gap-4 sm:grid-cols-3">
            <Link href="/signup" className="dq-glass-light rounded-2xl p-5 hover:shadow-md"><h2 className="font-bold text-dq-navy">Start 14-day free trial</h2><p className="mt-1 text-sm text-dq-navy/70">Create your school account and try the website, ERP and AI.</p></Link>
            <Link href="/company/contact" className="dq-glass-light rounded-2xl p-5 hover:shadow-md"><h2 className="font-bold text-dq-navy">Enterprise or multi-campus</h2><p className="mt-1 text-sm text-dq-navy/70">Speak with our team in English or Hindi for a quote.</p></Link>
            <Link href="/faq" className="dq-glass-light rounded-2xl p-5 hover:shadow-md"><h2 className="font-bold text-dq-navy">Questions about plans</h2><p className="mt-1 text-sm text-dq-navy/70">What each plan includes, upgrades, payment and GST.</p></Link>
          </div>
        </div>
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
