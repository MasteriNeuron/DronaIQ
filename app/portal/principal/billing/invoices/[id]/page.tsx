import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { call, RpcError } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { isPlatformAdminUser } from "@/lib/hq/server";
import { formatIstDateTime } from "@/lib/portal/format";
import styles from "./SubscriptionInvoice.module.css";
import { PrintInvoiceButton } from "./PrintInvoiceButton";

export const metadata: Metadata = {
  title: "Subscription Invoice",
  robots: { index: false, follow: false },
};

type Invoice = {
  invoice_no: string;
  issue_date: string;
  plan_name: string;
  billing_interval: string;
  period_start: string;
  period_end: string;
  taxable_paise: number;
  gst_bps: number;
  gst_paise: number;
  total_paise: number;
  supplier_json: { legal_name: string; address: string; gstin: string | null };
  customer_legal_name: string;
  customer_address: string;
  customer_gstin: string | null;
  payment_reference: string | null;
  status: string;
  credit_note_no: string | null;
  credit_note_paise: number;
  credit_note_ref: string | null;
};

const money = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2,
}).format(paise / 100);

function issueDate(value: string) {
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })
    .format(new Date(`${value}T00:00:00+05:30`));
}

export default async function SubscriptionInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const session = await getServerPortalSession();
  const { id } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) notFound();
  let invoice: Invoice;
  if (session && sessionCan(session, "billing:read")) {
    try {
      invoice = await call<Invoice>(createAdminClient(), "billing_invoice_get", {
        p_tenant_id: session.tenantId,
        p_actor: session.userId,
        p_invoice_id: id,
      });
    } catch (error) {
      if (error instanceof RpcError && error.code === "P0404") notFound();
      throw error;
    }
  } else {
    const user = await getAuthenticatedUser();
    if (!user) redirect(`/login?next=${encodeURIComponent("/portal/principal/billing/invoices/" + id)}`);
    if (!(await isPlatformAdminUser(user.id))) notFound();
    const { data, error } = await createAdminClient().from("platform_subscription_invoices").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error("Could not load subscription invoice.");
    if (!data) notFound();
    invoice = data as Invoice;
  }
  const period = `${formatIstDateTime(invoice.period_start)} – ${formatIstDateTime(invoice.period_end)}`;
  return (
    <main className={styles.sheet}>
      <div className={`${styles.printButton} mb-8 flex justify-end`}>
        <PrintInvoiceButton />
      </div>
      <header className="flex flex-wrap justify-between gap-6 border-b border-slate-300 pb-6">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-blue-900">DronaIQ subscription invoice</p>
          <h1 className="mt-2 text-3xl font-semibold">{invoice.invoice_no}</h1>
          <p className="mt-2 text-sm text-slate-600">Issue date: {issueDate(invoice.issue_date)} (IST)</p>
        </div>
        <p className="self-end text-sm font-medium uppercase text-slate-600">{invoice.status}</p>
      </header>

      <section className="grid gap-8 border-b border-slate-200 py-7 sm:grid-cols-2">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Supplier</h2>
          <p className="mt-2 font-semibold">{invoice.supplier_json.legal_name}</p>
          <p className="whitespace-pre-line text-sm text-slate-700">{invoice.supplier_json.address}</p>
          {invoice.supplier_json.gstin ? <p className="mt-1 text-sm">GSTIN: {invoice.supplier_json.gstin}</p> : null}
        </div>
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Billed to</h2>
          <p className="mt-2 font-semibold">{invoice.customer_legal_name}</p>
          <p className="whitespace-pre-line text-sm text-slate-700">{invoice.customer_address}</p>
          {invoice.customer_gstin ? <p className="mt-1 text-sm">GSTIN: {invoice.customer_gstin}</p> : null}
        </div>
      </section>

      <section className="py-7">
        <h2 className="text-lg font-semibold">Subscription details</h2>
        <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
          <div className="grid grid-cols-2 gap-4 border-b border-slate-200 p-4 text-sm">
            <span className="text-slate-600">Plan and interval</span><span className="text-right font-medium">{invoice.plan_name} · {invoice.billing_interval}</span>
            <span className="text-slate-600">Billing period</span><span className="text-right font-medium">{period}</span>
            <span className="text-slate-600">Taxable amount</span><span className={`${styles.money} text-right`}>{money(invoice.taxable_paise)}</span>
            {invoice.gst_bps > 0 ? <><span className="text-slate-600">GST ({(invoice.gst_bps / 100).toFixed(2)}%)</span><span className={`${styles.money} text-right`}>{money(invoice.gst_paise)}</span></> : null}
          </div>
          <div className="flex justify-between gap-4 bg-slate-50 p-4 font-semibold">
            <span>Total</span><span className={styles.money}>{money(invoice.total_paise)}</span>
          </div>
        </div>
        <p className="mt-4 text-sm text-slate-600">Payment reference: {invoice.payment_reference || "—"}</p>
        {invoice.credit_note_no ? (
          <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
            <p className="font-semibold">Credit note: {invoice.credit_note_no}</p>
            <p>Refunded amount: <span className={styles.money}>{money(invoice.credit_note_paise)}</span></p>
            <p>Refund reference: {invoice.credit_note_ref || "—"}</p>
          </div>
        ) : null}
      </section>
      <p className="border-t border-slate-200 pt-5 text-xs text-slate-500">This document records DronaIQ platform subscription billing only. It is separate from school parent-fee receipts.</p>
    </main>
  );
}
