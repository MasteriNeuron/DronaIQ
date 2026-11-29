import type { Metadata } from "next";
import { Badge, Card, PageHeader, Stat } from "@/components/admin/ui";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { EXTENSIONS, BASE_MONTHLY_RUPEES, PER_STUDENT_MONTHLY_RUPEES } from "@/lib/pricing/config";
import { waLink } from "@/lib/marketing/site";
import { trialState } from "@/lib/billing/trial";

export const metadata: Metadata = { title: "Plan & Billing · School admin", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function BillingPage() {
  const ctx = await requireAdmin("/admin/billing", "integrations.view");
  const db = createAdminClient();
  const now = new Date();
  const [tenant, ents, wallet] = await Promise.all([
    supabaseTenantStore.findTenantById(ctx.tenantId),
    supabaseTenantStore.listEntitlements(ctx.tenantId),
    db.from("tenant_wallets").select("balance").eq("tenant_id", ctx.tenantId).eq("wallet_type", "whatsapp_credits").maybeSingle(),
  ]);
  const trial = trialState(tenant?.status ?? "trial", ents.map((e) => e.validUntil), now);
  const on = new Set(ents.filter((e) => isEntitlementActive(e, now)).map((e) => e.pluginKey));
  const balance = Number((wallet.data as { balance?: number } | null)?.balance ?? 0);
  const ask = (what: string) => waLink(`Hello DronaIQ, this is ${ctx.tenantName} (${ctx.tenantSlug}). ${what}`);
  const btn = "inline-flex items-center rounded-lg bg-adm-navy px-4 py-2 text-sm font-medium text-white hover:bg-adm-navy-2";
  return (
    <>
      <PageHeader title="Plan & Billing" subtitle={`${ctx.tenantName} · ${BASE_MONTHLY_RUPEES.toLocaleString("en-IN")}/month + ₹${PER_STUDENT_MONTHLY_RUPEES} per student`} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Plan">
          <Stat label={trial.label} value={trial.headline} hint={trial.hint} tone={trial.tone} />
          <a href={ask("We would like to upgrade to a paid plan.")} rel="noopener" className={`${btn} mt-4`}>Request upgrade</a>
        </Card>
        <Card title="WhatsApp wallet">
          <Stat label="Message credits" value={balance.toLocaleString("en-IN")} hint={on.has("whatsapp_hub") ? "Used for fee, attendance and admission messages" : "Enable the WhatsApp Hub to use credits"} />
          <a href={ask("Please top up our WhatsApp wallet.")} rel="noopener" className={`${btn} mt-4`}>Request top-up</a>
        </Card>
        <Card title="Included in your base plan">
          <ul className="space-y-1 text-sm"><li>School website, 5 themes, Hindi + English</li><li>CBSE Appendix IX disclosure</li><li>DPDP consent vault</li></ul>
        </Card>
      </div>
      <Card title="Add-ons" className="mt-4">
        <ul className="divide-y divide-adm-line">
          {EXTENSIONS.map((e) => (
            <li key={e.key} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-56 flex-1"><p className="font-medium text-adm-navy">{e.label}</p><p className="text-sm text-adm-mute">{e.description}</p></div>
              {on.has(e.key) ? <Badge tone="ok">Enabled</Badge> : <><Badge tone="gold">Available</Badge><a href={ask(`Please enable ${e.label}.`)} rel="noopener" className="text-sm font-medium text-adm-navy underline underline-offset-2">Ask to enable</a></>}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
