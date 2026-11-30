import type { Metadata } from "next";
import { PlatformHqBillingDashboard } from "@/components/billing-ui/PlatformHqBillingDashboard";
import { requirePlatformAdmin } from "@/lib/hq/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Billing · Founder HQ", robots: { index: false, follow: false } };

export default async function HqBillingPage() {
  await requirePlatformAdmin();
  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-2xl font-semibold text-slate-900">Subscription billing</h1>
        <p className="mt-1 text-sm text-slate-600">Platform SaaS config, plans, verified revenue, and trials.</p>
      </header>
      <PlatformHqBillingDashboard />
    </div>
  );
}
