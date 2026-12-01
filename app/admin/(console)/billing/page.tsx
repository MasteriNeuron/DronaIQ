import type { Metadata } from "next";
import { Badge, Card, PageHeader, Stat } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { ADDON_LABEL, PLAN_IDS, PLANS, SELLABLE_ADDONS, isPlanId, offerActive, offerPercent, rupees } from "@/lib/plans/catalog";
import { MARKETPLACE_COPY } from "@/lib/admin/roles";
import { waLink } from "@/lib/marketing/site";
import { trialState } from "@/lib/billing/trial";

export const metadata: Metadata = { title: "Plan & Billing · School admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const ctx = await requireAdmin("/admin/billing", "integrations.view");
  const db = createAdminClient();
  const now = new Date();
  const [tenant, ents, wallet, planRow] = await Promise.all([
    supabaseTenantStore.findTenantById(ctx.tenantId),
    supabaseTenantStore.listEntitlements(ctx.tenantId),
    db.from("tenant_wallets").select("balance").eq("tenant_id", ctx.tenantId).eq("wallet_type", "whatsapp_credits").maybeSingle(),
    db.from("tenants").select("plan").eq("id", ctx.tenantId).maybeSingle(),
  ]);
  const planId = (planRow.data as { plan?: string | null } | null)?.plan;
  const plan = isPlanId(planId) ? PLANS[planId] : null;
  const next = plan ? PLAN_IDS.slice(PLAN_IDS.indexOf(plan.id) + 1).map((id) => PLANS[id]).find((p) => p.offerYearly !== null) ?? null : PLANS.foundation;
  const offer = offerActive(now);
  const trial = trialState(tenant?.status ?? "trial", ents.map((e) => e.validUntil), now);
  const on = new Set(ents.filter((e) => isEntitlementActive(e, now)).map((e) => e.pluginKey));
  const balance = Number((wallet.data as { balance?: number } | null)?.balance ?? 0);
  const ask = (what: string) => waLink(`Hello DronaIQ, this is ${ctx.tenantName} (${ctx.tenantSlug}). ${what}`);
  const btn = "inline-flex items-center rounded-lg bg-adm-navy px-4 py-2 text-sm font-medium text-white hover:bg-adm-navy-2";
  return (
    <>
      <PageHeader title="Plan & Billing" subtitle={plan ? `${ctx.tenantName} · ${plan.name} plan` : ctx.tenantName} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Plan">
          <Stat label={plan ? plan.name : trial.label} value={plan ? (plan.offerYearly ? `${rupees(plan.offerYearly)}/yr` : "Quoted") : trial.headline} hint={plan ? plan.tagline : trial.hint} tone={plan ? "ok" : trial.tone} />
          {next ? (
            <a href={ask(`We would like to move to the ${next.name} plan.`)} rel="noopener" className={`${btn} mt-4`}>
              Upgrade to {next.name}{next.offerYearly ? ` · ${rupees(next.offerYearly)}/yr` : ""}
            </a>
          ) : null}
          {offer && next && offerPercent(next) > 0 ? <p className="mt-2 text-xs text-adm-mute">Launch offer: {offerPercent(next)}% off for annual payment, price locked for 2 years.</p> : null}
        </Card>
        <Card title="WhatsApp wallet">
          <Stat label="Message credits" value={balance.toLocaleString("en-IN")} hint={on.has("whatsapp_hub") ? "Used for fee, attendance and admission messages" : "Enable the WhatsApp Hub to use credits"} />
          <a href={ask("Please top up our WhatsApp wallet.")} rel="noopener" className={`${btn} mt-4`}>Request top-up</a>
        </Card>
        <Card title="In your plan">
          <ul className="space-y-1 text-sm">
            {SELLABLE_ADDONS.filter((k) => on.has(k)).map((k) => <li key={k}>✓ {MARKETPLACE_COPY[k]}</li>)}
            {on.size === 0 ? <li className="text-adm-mute">Nothing switched on yet.</li> : null}
          </ul>
        </Card>
      </div>
      <Card title="Add to your plan" className="mt-4">
        <ul className="divide-y divide-adm-line">
          {SELLABLE_ADDONS.filter((k) => !on.has(k)).map((k) => (
            <li key={k} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-56 flex-1"><p className="font-medium text-adm-navy">{MARKETPLACE_COPY[k]}</p><p className="text-sm text-adm-mute">Included from the {PLAN_IDS.map((id) => PLANS[id]).find((p) => p.plugins.includes(k))?.name ?? "Enterprise"} plan, or as a single add-on.</p></div>
              <Badge tone="gold">Available</Badge><a href={ask(`Please add ${ADDON_LABEL[k]} to our plan.`)} rel="noopener" className="text-sm font-medium text-adm-navy underline underline-offset-2">Ask to add</a>
            </li>
          ))}
          {SELLABLE_ADDONS.every((k) => on.has(k)) ? <li className="py-3 text-sm text-adm-mute">Everything is switched on.</li> : null}
        </ul>
      </Card>
    </>
  );
}
