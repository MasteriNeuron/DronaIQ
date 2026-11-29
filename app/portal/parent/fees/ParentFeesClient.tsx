"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ParentFeeWorkspace } from "@/components/parent-fees";
import type { FeeLineItem, FeePaymentRecord, FeePaymentRecordStatus, ParentWardSummary, PaymentActionResult, ReceiptTriggerPayload } from "@/components/parent-fees/types";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { PortalApiError, portalFetchJson } from "@/lib/portal/api";

interface DueItem { id: string; invoice_no: string; period_label: string; due_date: string; gross_paise: number; sibling_discount_paise: number; late_fee_paise: number; paid_paise: number; balance_paise: number; status: "open" | "partial" | "paid" | "void"; overdue: boolean }
interface DuesResponse {
  items: DueItem[];
  payments: Array<{ id: string; amount_paise: number; method: string | null; status: string; provider: string | null; provider_txn_id: string | null; received_at: string | null; created_at: string }>;
  open_orders: Array<{ id: string; amount_paise: number; status: string; provider: string | null; created_at: string }>;
}
interface StartResponse { order_id: string | null; amount_paise: number; invoice_count: number; checkout: { key_id: string; provider_order_id: string | null; amount_paise: number; currency: "INR" } | null }
interface VerifyResponse { order_id: string; outcome: "confirmed" | "pending_confirmation" | "failed"; fee_payment_id: string | null }

interface RazorpayResponse { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }
interface RazorpayOptions { key: string; order_id: string; amount: number; currency: string; name: string; description: string; handler: (r: RazorpayResponse) => void; modal: { ondismiss: () => void }; theme: { color: string } }
interface RazorpayCtor { new (o: RazorpayOptions): { open(): void; on(ev: "payment.failed", cb: () => void): void } }
declare global { interface Window { Razorpay?: RazorpayCtor } }

const receiptNoFor = (paymentId: string) => `RCT-${paymentId.slice(0, 8).toUpperCase()}`;
const ORDER_STATUS: Record<string, FeePaymentRecordStatus> = { created: "created", attempted: "attempted", failed: "failed" };

function loadCheckout(): Promise<RazorpayCtor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js"; s.async = true;
    s.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Razorpay did not load")));
    s.onerror = () => reject(new Error("Could not load the payment window"));
    document.head.appendChild(s);
  });
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const newKey = () => `fee-${crypto.randomUUID().replace(/-/g, "")}`;

export interface ParentFeesClientProps { schoolName: string; email: string | null; role: string; academicSession: string | null; wards: ParentWardSummary[] }

export function ParentFeesClient({ schoolName, email, role, academicSession, wards }: ParentFeesClientProps) {
  const [wardId, setWardId] = useState(wards[0]?.studentId ?? "");
  const [dues, setDues] = useState<DuesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [staleError, setStaleError] = useState<string | null>(null);
  const [auth, setAuth] = useState<"ok" | "unauthorized" | "forbidden">("ok");
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(async (id: string, quiet = false) => {
    if (!id) { setLoading(false); return; }
    abort.current?.abort();
    const ac = new AbortController(); abort.current = ac;
    if (!quiet) setLoading(true);
    try {
      const d = await portalFetchJson<DuesResponse>(`/api/v1/payments/dues?student_id=${encodeURIComponent(id)}`, { signal: ac.signal });
      setDues(d); setError(null); setStaleError(null); setAuth("ok");
    } catch (e) {
      if (ac.signal.aborted) return;
      if (e instanceof PortalApiError && e.status === 401) setAuth("unauthorized");
      else if (e instanceof PortalApiError && e.status === 403) setAuth("forbidden");
      else if (quiet && dues) setStaleError("Could not refresh the latest fee records.");
      else { setDues(null); setError("We could not load the fee records. Please try again."); }
    } finally { if (!ac.signal.aborted) setLoading(false); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(wardId), 0);   // fetch after mount, outside the effect body
    return () => { clearTimeout(t); abort.current?.abort(); };
  }, [wardId, load]);

  const ward = wards.find((w) => w.studentId === wardId) ?? wards[0];
  const feeItems: FeeLineItem[] = useMemo(() => (dues?.items ?? []).map((i) => ({
    id: i.id, studentId: wardId, title: i.period_label, invoiceNo: i.invoice_no, periodLabel: i.period_label, dueDate: i.due_date,
    assessedPaise: i.gross_paise, concessionPaise: i.sibling_discount_paise, finePaise: i.late_fee_paise, paidPaise: i.paid_paise, balancePaise: i.balance_paise,
    status: i.overdue ? "overdue" : i.status,
  })), [dues, wardId]);

  const paymentRecords: FeePaymentRecord[] = useMemo(() => [
    ...(dues?.open_orders ?? []).map((o): FeePaymentRecord => ({ id: o.id, studentId: wardId, amountPaise: o.amount_paise, provider: o.provider, status: ORDER_STATUS[o.status] ?? "pending", timestampIso: o.created_at, receiptNo: null })),
    ...(dues?.payments ?? []).map((p): FeePaymentRecord => ({ id: p.id, studentId: wardId, amountPaise: p.amount_paise, method: p.method, provider: p.provider, referenceNo: p.provider_txn_id, status: p.status === "reversed" ? "reversed" : "succeeded",
      timestampIso: p.received_at ?? p.created_at, receiptNo: p.status === "succeeded" ? receiptNoFor(p.id) : null, feePaymentId: p.id })),
  ], [dues, wardId]);

  /** Pays this fee plus anything older (the ledger applies money oldest-first). The amount comes from the server, and only a captured payment is called confirmed. */
  const pay = useCallback(async (item: FeeLineItem, w: ParentWardSummary): Promise<PaymentActionResult> => {
    try {
      const started = await portalFetchJson<StartResponse>("/api/v1/payments/dues/pay", { method: "POST", body: { student_id: w.studentId, up_to_invoice_id: item.id, idempotency_key: newKey() } });
      if (!started.checkout?.provider_order_id) return { outcome: "failed", message: "Online payment is not switched on for this school yet. Please pay at the school office." };
      const Razorpay = await loadCheckout();
      const co = started.checkout;
      const verdict = await new Promise<PaymentActionResult>((resolve) => {
        const rz = new Razorpay({
          key: co.key_id, order_id: co.provider_order_id!, amount: co.amount_paise, currency: co.currency, name: schoolName,
          description: started.invoice_count > 1 ? `Fees for ${w.studentName} (includes ${started.invoice_count - 1} earlier fee${started.invoice_count > 2 ? "s" : ""} due first)` : `Fees for ${w.studentName}`,
          theme: { color: "#1648C7" },
          modal: { ondismiss: () => resolve({ outcome: "failed", message: "The payment window was closed before the payment finished. Nothing is confirmed." }) },
          handler: (r) => {
            void (async () => {
              try {
                let v = await portalFetchJson<VerifyResponse>("/api/v1/payments/verify", { method: "POST", body: r });
                for (let n = 0; n < 6 && v.outcome === "pending_confirmation"; n++) { await pause(2500); v = await portalFetchJson<VerifyResponse>(`/api/v1/payments/orders/${encodeURIComponent(v.order_id)}`); }
                resolve(v.outcome === "confirmed" ? { outcome: "confirmed", message: "Payment confirmed by the school's bank partner.", receiptNo: v.fee_payment_id ? receiptNoFor(v.fee_payment_id) : null }
                  : v.outcome === "failed" ? { outcome: "failed", message: "The payment did not go through. You have not been charged for this attempt." }
                  : { outcome: "pending_confirmation", message: "We have your payment details and are waiting for the bank to confirm. This page will show it as paid once it is confirmed." });
              } catch { resolve({ outcome: "pending_confirmation", message: "We could not confirm the payment yet. If money left your account, it will appear here once the bank confirms it." }); }
            })();
          },
        });
        rz.on("payment.failed", () => resolve({ outcome: "failed", message: "The payment did not go through. You can try again." }));
        rz.open();
      });
      void load(w.studentId, true);
      return verdict;
    } catch (e) {
      return { outcome: "failed", message: e instanceof PortalApiError && e.status === 422 ? "There is nothing left to pay for this fee." : "We could not start the payment. Please try again." };
    }
  }, [schoolName, load]);

  const viewReceipt = useCallback((p: ReceiptTriggerPayload) => {
    const id = p.source === "payment_record" ? p.record.feePaymentId : null;
    if (id) window.open(`/portal/print/fee-receipt/${encodeURIComponent(id)}`, "_blank", "noopener,noreferrer");
  }, []);

  return (
    <PortalShell roleLabel="Parent" workspaceTitle="Fees & Payments" schoolName={schoolName} userLabel={email} navGroups={PARENT_NAV} homeHref="/portal/parent"
      headerSlot={<WorkspaceSwitcher activeWorkspace="parent" role={role} schoolName={schoolName} />}
      drawerSlot={<WorkspaceSwitcher activeWorkspace="parent" role={role} schoolName={schoolName} variant="panel" />}>
      <ParentFeeWorkspace schoolName={schoolName} academicSession={academicSession} wards={wards} selectedWardId={ward?.studentId} onSelectWard={setWardId}
        feeItems={feeItems} feeItemsAvailable={dues !== null} feeItemsUnavailableReason={dues ? null : error}
        paymentRecords={paymentRecords} paymentRecordsAvailable={dues !== null} paymentsUnavailableReason={dues ? null : error}
        loading={loading} error={dues ? null : error} staleError={staleError} authState={auth} onRetry={() => void load(wardId)}
        onSelectPayItem={pay} onViewReceipt={viewReceipt} />
    </PortalShell>
  );
}
