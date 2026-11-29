"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type PlanPrice = { interval: "monthly" | "annual"; taxable_paise: number };
type Plan = { plan_key: string; name: string; description: string; prices: PlanPrice[] };
type Invoice = { id: string; invoice_no: string; total_paise: number; issue_date: string; status: string };
type Subscription = {
  subscription: null | { status: string; plan_name: string; current_period_end: string | null; trial_ends_at: string | null; cancel_at_period_end: boolean };
  invoices: Invoice[];
  orders: Array<{ id: string; status: string; created_at: string; total_paise: number }>;
};
type Catalogue = { billing_ready: boolean; gst_bps: number; plans: Plan[] };
type CheckoutResult = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayOptions = {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  handler: (result: CheckoutResult) => void;
  modal: { ondismiss: () => void };
  theme: { color: string };
};
interface RazorpayCtor {
  new (options: RazorpayOptions): { open: () => void; on: (event: "payment.failed", callback: () => void) => void };
}

declare global {
  interface Window { Razorpay?: RazorpayCtor }
}

async function api<T>(url: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
    cache: "no-store",
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string; message?: string };
  if (!response.ok) throw new Error(result.message || result.error || "Billing request failed.");
  return result;
}

function inr(paise: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(paise / 100);
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    const script = existing ?? document.createElement("script");
    script.addEventListener("load", () => resolve(), { once: true });
    script.addEventListener("error", () => reject(new Error("Razorpay Checkout could not be loaded.")), { once: true });
    if (!existing) {
      script.src = "https://checkout.razorpay.com/v1/checkout.js";
      script.async = true;
      document.head.appendChild(script);
    }
  });
}

export function SchoolBillingWorkspace({ canManage }: { canManage: boolean }) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [planKey, setPlanKey] = useState("");
  const [interval, setInterval] = useState<"monthly" | "annual">("monthly");
  const [legalName, setLegalName] = useState("");
  const [address, setAddress] = useState("");
  const [gstin, setGstin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  async function refresh() {
    const [plans, current] = await Promise.all([
      api<Catalogue>("/api/v1/billing/plans"),
      api<Subscription>("/api/v1/billing/subscription"),
    ]);
    setCatalogue(plans);
    setSubscription(current);
    setPlanKey((selected) => selected || plans.plans[0]?.plan_key || "");
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api<Catalogue>("/api/v1/billing/plans"),
      api<Subscription>("/api/v1/billing/subscription"),
    ]).then(([plans, current]) => {
      if (!active) return;
      setCatalogue(plans);
      setSubscription(current);
      setPlanKey((selected) => selected || plans.plans[0]?.plan_key || "");
    }).catch((error: unknown) => {
      if (active) setMessage(error instanceof Error ? error.message : "Could not load billing.");
    });
    return () => { active = false; };
  }, []);

  async function startCheckout() {
    if (!canManage || !catalogue?.billing_ready || !planKey) return;
    setBusy(true);
    setCheckoutOpen(true);
    setMessage("");
    try {
      const order = await api<{ order_id: string; internal_order_id: string; amount_paise: number; currency: string; key_id: string }>(
        "/api/v1/billing/checkout/order",
        "POST",
        {
          plan_key: planKey,
          interval,
          idempotency_key: crypto.randomUUID(),
          billing: { legal_name: legalName, address, gstin },
        },
      );
      await loadRazorpay();
      if (!window.Razorpay) throw new Error("Razorpay Checkout is unavailable.");
      const checkout = new window.Razorpay({
        key: order.key_id,
        amount: order.amount_paise,
        currency: order.currency,
        order_id: order.order_id,
        name: "DronaIQ",
        description: "DronaIQ school platform subscription",
        handler: (result) => {
          void (async () => {
            const verified = await api<{ outcome: string }>("/api/v1/billing/checkout/verify", "POST", result);
            if (verified.outcome === "confirmed") {
              setMessage("Payment confirmed by DronaIQ.");
              await refresh();
              return;
            }
            setMessage("Awaiting confirmation from DronaIQ. Your plan will update after payment is confirmed.");
            for (let attempt = 0; attempt < 40; attempt += 1) {
              await new Promise((resolve) => window.setTimeout(resolve, 3000));
              const current = await api<{ outcome: string }>(`/api/v1/billing/orders/${order.internal_order_id}`);
              if (current.outcome === "confirmed") {
                setMessage("Payment confirmed by DronaIQ.");
                await refresh();
                return;
              }
              if (current.outcome === "failed") {
                setMessage("Payment was not confirmed. You can try checkout again.");
                await refresh();
                return;
              }
            }
            setMessage("Awaiting confirmation. Check this page again shortly; your plan changes only after confirmation.");
          })().catch((error: unknown) => setMessage(error instanceof Error ? error.message : "Could not verify the payment response."))
            .finally(() => setCheckoutOpen(false));
        },
        modal: { ondismiss: () => { setCheckoutOpen(false); setMessage("Checkout closed. No subscription was activated."); } },
        theme: { color: "#0A2142" },
      });
      checkout.open();
    } catch (error) {
      setCheckoutOpen(false);
      setMessage(error instanceof Error ? error.message : "Could not start checkout.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelSubscription() {
    setBusy(true);
    setMessage("");
    try {
      await api("/api/v1/billing/subscription/cancel", "POST", {});
      setMessage("Cancellation recorded.");
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not cancel the subscription.");
    } finally {
      setBusy(false);
    }
  }

  if (!catalogue || !subscription) {
    return <p role="status" className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">{message || "Loading subscription billing…"}</p>;
  }
  const selectedPlan = catalogue.plans.find((plan) => plan.plan_key === planKey);
  const selectedPrice = selectedPlan?.prices.find((price) => price.interval === interval);

  return (
    <div className="space-y-6">
      {message ? <p role="status" className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">{message}</p> : null}
      {subscription.subscription ? (
        <section className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold text-slate-900">Current subscription</h2>
          <p className="mt-2 text-sm text-slate-700">{subscription.subscription.plan_name} · {subscription.subscription.status.replaceAll("_", " ")}</p>
          {subscription.subscription.current_period_end ? <p className="mt-1 text-sm text-slate-600">Period ends {new Date(subscription.subscription.current_period_end).toLocaleDateString("en-IN")}</p> : null}
          {subscription.subscription.trial_ends_at ? <p className="mt-1 text-sm text-slate-600">Trial ends {new Date(subscription.subscription.trial_ends_at).toLocaleDateString("en-IN")}</p> : null}
          {subscription.subscription.cancel_at_period_end ? <p className="mt-2 text-sm text-amber-800">Cancellation is scheduled for the end of the current period.</p> : null}
          {canManage && !subscription.subscription.cancel_at_period_end && !["cancelled", "expired"].includes(subscription.subscription.status) ? (
            <button type="button" disabled={busy} onClick={cancelSubscription} className="mt-4 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium disabled:opacity-50">Cancel subscription</button>
          ) : null}
        </section>
      ) : <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">No DronaIQ subscription is active for this school.</p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">Available plans</h2>
        {!catalogue.billing_ready || catalogue.plans.length === 0 ? (
          <p className="mt-3 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">Contact sales / Billing setup in progress. Checkout will be available when DronaIQ billing is configured.</p>
        ) : (
          <>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {catalogue.plans.map((plan) => (
                <button key={plan.plan_key} type="button" onClick={() => setPlanKey(plan.plan_key)} aria-pressed={planKey === plan.plan_key}
                  className={`rounded-xl border p-4 text-left ${planKey === plan.plan_key ? "border-blue-700 ring-2 ring-blue-100" : "border-slate-200"}`}>
                  <span className="font-semibold text-slate-900">{plan.name}</span>
                  <span className="mt-1 block text-sm text-slate-600">{plan.description}</span>
                  <span className="mt-3 block text-sm font-medium text-slate-800">
                    {plan.prices.length ? plan.prices.map((price) => `${price.interval}: ${inr(price.taxable_paise)}`).join(" · ") : "Contact sales"}
                  </span>
                </button>
              ))}
            </div>
            {canManage ? (
              <div className="mt-5 grid gap-4 border-t border-slate-100 pt-5 md:grid-cols-2">
                <label className="text-sm font-medium text-slate-700">Billing interval
                  <select value={interval} onChange={(event) => setInterval(event.target.value as "monthly" | "annual")} className="mt-1 block w-full rounded-lg border border-slate-300 p-2">
                    <option value="monthly">Monthly</option><option value="annual">Annual</option>
                  </select>
                </label>
                <div className="text-sm text-slate-700">
                  {selectedPrice ? (() => {
                    const gst = Math.floor((selectedPrice.taxable_paise * catalogue.gst_bps + 5000) / 10000);
                    return <p className="pt-6">Taxable amount: <span className="tabular-nums">{inr(selectedPrice.taxable_paise)}</span>{gst > 0 ? <> · GST: <span className="tabular-nums">{inr(gst)}</span></> : null}<br />Total: <span className="tabular-nums">{inr(selectedPrice.taxable_paise + gst)}</span></p>;
                  })() : <p className="pt-6">This plan is not priced for online checkout.</p>}
                </div>
                <label className="text-sm font-medium text-slate-700">Customer legal name
                  <input value={legalName} onChange={(event) => setLegalName(event.target.value)} autoComplete="organization" required className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <label className="text-sm font-medium text-slate-700">Billing address
                  <input value={address} onChange={(event) => setAddress(event.target.value)} autoComplete="street-address" required className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <label className="text-sm font-medium text-slate-700 md:col-span-2">Customer GSTIN (optional)
                  <input value={gstin} onChange={(event) => setGstin(event.target.value)} autoComplete="off" className="mt-1 block w-full rounded-lg border border-slate-300 p-2" />
                </label>
                <button type="button" disabled={busy || checkoutOpen || !catalogue.billing_ready || !selectedPrice} onClick={startCheckout}
                  className="rounded-lg bg-blue-900 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 md:col-span-2">
                  {busy ? "Starting checkout…" : selectedPrice ? "Continue to DronaIQ checkout" : "Contact sales"}
                </button>
              </div>
            ) : <p className="mt-4 text-sm text-slate-600">Only a Principal or Super Admin with billing management access can start checkout.</p>}
          </>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold text-slate-900">DronaIQ subscription invoices</h2>
        {subscription.invoices.length ? (
          <ul className="mt-3 divide-y divide-slate-100">
            {subscription.invoices.map((invoice) => (
              <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <span>{invoice.invoice_no} · {new Date(invoice.issue_date).toLocaleDateString("en-IN")} · {inr(invoice.total_paise)}</span>
                <Link className="font-medium text-blue-800 underline" href={`/portal/principal/billing/invoices/${invoice.id}`}>Print invoice</Link>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-slate-600">Invoices appear here after verified payment.</p>}
      </section>
    </div>
  );
}
