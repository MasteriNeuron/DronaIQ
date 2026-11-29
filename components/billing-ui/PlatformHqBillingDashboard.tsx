"use client";

import { useEffect, useState } from "react";

type Config = {
  supplier_legal_name: string | null;
  supplier_address: string | null;
  supplier_gstin: string | null;
  gst_bps: number;
  trial_days: number;
  billing_ready: boolean;
};
type Plan = {
  id: string;
  plan_key: string;
  name: string;
  is_active: boolean;
  prices: Array<{ billing_interval: "monthly" | "annual"; amount_paise: number }>;
};
type Overview = {
  paying_schools: number;
  revenue_paise: number;
  refunded_paise: number;
  by_status: Record<string, number>;
};

async function request<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({})) as T & { error?: string; message?: string };
  if (!response.ok) throw new Error(data.message || data.error || "HQ billing request failed.");
  return data;
}

const paiseText = (value: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(value / 100);

export function PlatformHqBillingDashboard() {
  const [config, setConfig] = useState<Config | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tenantId, setTenantId] = useState("");
  const [trialPlan, setTrialPlan] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function refresh() {
    const [cfg, planResponse, stats] = await Promise.all([
      request<Config>("/api/v1/hq/billing/config"),
      request<{ plans: Plan[] }>("/api/v1/hq/billing/plans"),
      request<Overview>("/api/v1/hq/billing/overview"),
    ]);
    setConfig(cfg);
    setPlans(planResponse.plans);
    setOverview(stats);
    setTrialPlan((selected) => selected || planResponse.plans[0]?.plan_key || "");
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      request<Config>("/api/v1/hq/billing/config"),
      request<{ plans: Plan[] }>("/api/v1/hq/billing/plans"),
      request<Overview>("/api/v1/hq/billing/overview"),
    ]).then(([cfg, planResponse, stats]) => {
      if (!active) return;
      setConfig(cfg);
      setPlans(planResponse.plans);
      setOverview(stats);
      setTrialPlan((selected) => selected || planResponse.plans[0]?.plan_key || "");
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "Could not load HQ billing.");
    });
    return () => { active = false; };
  }, []);

  async function saveConfig(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config) return;
    setBusy(true);
    setMessage("");
    try {
      const saved = await request<Config>("/api/v1/hq/billing/config", "PUT", {
        supplier_legal_name: config.supplier_legal_name?.trim() || null,
        supplier_address: config.supplier_address?.trim() || null,
        supplier_gstin: config.supplier_gstin?.trim() || null,
        gst_bps: Number(config.gst_bps),
      });
      setConfig(saved);
      setMessage("Billing configuration saved and audited.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save billing configuration.");
    } finally {
      setBusy(false);
    }
  }

  async function savePlan(plan: Plan, form: HTMLFormElement) {
    setBusy(true);
    setMessage("");
    const formData = new FormData(form);
    const monthly = String(formData.get("monthly") ?? "").trim();
    const annual = String(formData.get("annual") ?? "").trim();
    try {
      await request(`/api/v1/hq/billing/plans/${plan.plan_key}`, "PATCH", {
        is_active: formData.get("active") === "on",
        monthly_price_paise: monthly ? Number(monthly) : null,
        annual_price_paise: annual ? Number(annual) : null,
      });
      setMessage(`${plan.name} updated and audited.`);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : `Could not update ${plan.name}.`);
    } finally {
      setBusy(false);
    }
  }

  async function createTrial(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const result = await request<{ trial_ends_at: string }>("/api/v1/hq/billing/trials", "POST", { tenant_id: tenantId, plan_key: trialPlan });
      setMessage(`Trial provisioned through ${new Date(result.trial_ends_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.`);
      setTenantId("");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not provision trial.");
    } finally {
      setBusy(false);
    }
  }

  if (!config || !overview) return <p role="status" className="rounded-xl border border-slate-200 bg-white p-5">{message || "Loading billing controls…"}</p>;

  return (
    <div className="space-y-6">
      {message ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">{message}</p> : null}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">Paying schools</p><p className="mt-1 text-2xl font-semibold">{overview.paying_schools}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">Collected (net)</p><p className="mt-1 text-2xl font-semibold tabular-nums">{paiseText(overview.revenue_paise)}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">Refunds</p><p className="mt-1 text-2xl font-semibold tabular-nums">{paiseText(overview.refunded_paise)}</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-sm text-slate-500">Billing ready</p><p className="mt-1 text-2xl font-semibold">{config.billing_ready ? "Yes" : "No"}</p></div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Supplier and tax configuration</h2>
        <p className="mt-1 text-sm text-slate-600">Checkout remains disabled until a supplier legal name and billing address are configured.</p>
        <form onSubmit={saveConfig} className="mt-4 grid gap-4 md:grid-cols-2">
          <label className="text-sm font-medium">Supplier legal name
            <input value={config.supplier_legal_name ?? ""} onChange={(event) => setConfig({ ...config, supplier_legal_name: event.target.value })} maxLength={200} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <label className="text-sm font-medium">Supplier GSTIN (optional)
            <input value={config.supplier_gstin ?? ""} onChange={(event) => setConfig({ ...config, supplier_gstin: event.target.value })} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <label className="text-sm font-medium md:col-span-2">Supplier billing address
            <textarea value={config.supplier_address ?? ""} onChange={(event) => setConfig({ ...config, supplier_address: event.target.value })} maxLength={1000} rows={3} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <label className="text-sm font-medium">GST (basis points, 0-5000)
            <input type="number" min={0} max={5000} step={1} value={config.gst_bps} onChange={(event) => setConfig({ ...config, gst_bps: Number(event.target.value) })} className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <p className="self-end text-sm text-slate-600">Trial duration: {config.trial_days} days (set through platform operations).</p>
          <button disabled={busy} className="rounded-lg bg-blue-900 px-4 py-2 font-semibold text-white disabled:opacity-50 md:col-span-2">Save configuration</button>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Plans and prices</h2>
        <p className="mt-1 text-sm text-slate-600">Prices are whole paise. Inactive plan prices are hidden until reviewed; enter confirmed prices before enabling online checkout. Leave an interval blank to keep it unpriced and show Contact sales.</p>
        <div className="mt-4 space-y-4">
          {plans.map((plan) => (
            <form key={plan.id} onSubmit={(event) => { event.preventDefault(); void savePlan(plan, event.currentTarget); }} className="grid gap-3 rounded-xl border border-slate-200 p-4 md:grid-cols-4">
              <div className="font-semibold">{plan.name}<span className="mt-1 block text-xs font-normal text-slate-500">{plan.plan_key}</span></div>
              <label className="text-sm">Monthly price (paise)
                <input name="monthly" type="number" min={1} step={1} defaultValue={plan.prices.find((p) => p.billing_interval === "monthly")?.amount_paise ?? ""} className="mt-1 block w-full rounded-lg border p-2" />
              </label>
              <label className="text-sm">Annual price (paise)
                <input name="annual" type="number" min={1} step={1} defaultValue={plan.prices.find((p) => p.billing_interval === "annual")?.amount_paise ?? ""} className="mt-1 block w-full rounded-lg border p-2" />
              </label>
              <div className="flex items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-sm"><input name="active" type="checkbox" defaultChecked={plan.is_active} /> Active</label>
                <button disabled={busy} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium disabled:opacity-50">Save</button>
              </div>
            </form>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">Provision a trial</h2>
        <p className="mt-1 text-sm text-slate-600">The trial end date is generated by the server from the configured trial duration. A tenant can receive only one billing trial.</p>
        <form onSubmit={createTrial} className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="text-sm">Tenant ID
            <input value={tenantId} onChange={(event) => setTenantId(event.target.value)} required className="mt-1 block w-full rounded-lg border p-2" />
          </label>
          <label className="text-sm">Trial plan
            <select value={trialPlan} onChange={(event) => setTrialPlan(event.target.value)} className="mt-1 block w-full rounded-lg border p-2">
              {plans.map((plan) => <option key={plan.plan_key} value={plan.plan_key}>{plan.name}</option>)}
            </select>
          </label>
          <button disabled={busy || !trialPlan} className="self-end rounded-lg bg-blue-900 px-4 py-2 font-semibold text-white disabled:opacity-50">Provision trial</button>
        </form>
        <p className="mt-3 text-xs text-slate-500">Subscription states: {Object.entries(overview.by_status).map(([status, count]) => `${status.replaceAll("_", " ")} ${count}`).join(" · ") || "No subscriptions yet"}.</p>
      </section>
    </div>
  );
}
