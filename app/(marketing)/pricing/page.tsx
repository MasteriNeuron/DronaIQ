import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { getPublicBillingCatalogue } from "@/lib/modules/billing/public";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { buildMarketingMetadata } from "@/lib/seo/metadata";
import { buildBreadcrumbListSchema } from "@/lib/seo/schema";
import { JsonLdScript } from "@/components/seo/JsonLdScript";
import { PricingCalculator } from "@/components/marketing/PricingCalculator";
import { buildSoftwareApplicationSchema } from "@/lib/seo/schema";
import { TRIAL_DAYS } from "@/lib/marketing/catalog";

export const metadata: Metadata = buildMarketingMetadata({
  path: "/pricing",
  title: "School Platform Pricing & 14-Day Free Trial",
  description: "Explore DronaIQ Indian K-12 school platform subscription plans and GST billing when published, or start with a 14-day guided school trial.",
  image: "default",
});

const inr = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(paise / 100);

export default async function PricingPage() {
  const [catalogue, session] = await Promise.all([getPublicBillingCatalogue(), getServerPortalSession()]);
  const canManage = Boolean(session && sessionCan(session, "billing:manage"));
  const plans = catalogue.plans;
  return (
    <main className="mx-auto max-w-6xl px-4 py-12">
      <JsonLdScript
        data={[
          buildBreadcrumbListSchema([
            { name: "Home", path: "/" },
            { name: "Pricing", path: "/pricing" },
          ]),
          buildSoftwareApplicationSchema({ name: "DronaIQ School Operating System", description: "School ERP, school website and role portals for Indian K-12 schools, priced per school size.", path: "/pricing", withOffer: true }),
        ]}
      />
      <nav aria-label="Breadcrumb" className="mb-4 text-xs text-dq-charcoal/65">
        <ol className="flex items-center gap-1.5">
          <li><Link href="/" className="hover:text-dq-navy hover:underline">Home</Link></li>
          <li className="flex items-center gap-1.5"><ChevronRight className="h-3 w-3" aria-hidden /><span className="font-semibold text-dq-navy" aria-current="page">Pricing</span></li>
        </ol>
      </nav>
      <h1 className="font-display drona-navy text-4xl font-semibold">Pricing that scales with your school</h1>
      {!catalogue.billing_ready || plans.length === 0 ? (
        <div className="mt-6 space-y-6">
          <p className="max-w-2xl text-lg text-dq-charcoal/75">One simple rate card, priced by the size of your school. Build your quote below; GST is added at checkout. Every school starts with a {TRIAL_DAYS}-day free trial, no card needed.</p>
          <PricingCalculator />
          <div className="grid gap-4 sm:grid-cols-3">
            <Link href="/signup" className="dq-glass-light rounded-2xl p-5 hover:shadow-md"><h2 className="font-bold text-dq-navy">Start 14-day free trial</h2><p className="mt-1 text-sm text-dq-navy/70">Create your school account and try the Aurora site and portals.</p></Link>
            <Link href="/company/contact" className="dq-glass-light rounded-2xl p-5 hover:shadow-md"><h2 className="font-bold text-dq-navy">Request institutional quote</h2><p className="mt-1 text-sm text-dq-navy/70">Speak with our team in English or Hindi for school-size pricing.</p></Link>
            <Link href="/resources/product-tour" className="dq-glass-light rounded-2xl p-5 hover:shadow-md"><h2 className="font-bold text-dq-navy">Review platform scope</h2><p className="mt-1 text-sm text-dq-navy/70">Inspect what is included across portals, ClearPay fees, and AI.</p></Link>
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
