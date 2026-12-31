"use client";

import { useState } from "react";
import { Plus, ScanSearch, Wallet } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { formatInrFromPaise } from "@/lib/portal/format";
import { istToday, parseRupeesToPaise } from "@/lib/admin/format";
import { fmtQty, labelFor, num } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, SearchBox, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, useTable, day } from "../kit";
import { useVendors, vendorOptions } from "../lookups";
import type { BankAccount, Caps, Invoice, MatchResult } from "../types";
import { DocumentsPanel } from "./DocumentsPanel";

const MATCH = ["pending", "matched", "discrepancy", "override_approved", "disputed"].map((v) => ({ value: v, label: labelFor(v) }));
const PAY = [{ value: "unpaid", label: "Unpaid" }, { value: "approved_for_payment", label: "Approved for payment" }, { value: "paid", label: "Paid" }, { value: "cancelled", label: "Cancelled" }];

export function InvoicesScreen({ caps }: { caps: Caps }) {
  const [match, setMatch] = useState(""); const [pay, setPay] = useState("");
  const r = useResource((signal) => api.procurement.invoices({ match_status: match || undefined, payment_status: pay || undefined, limit: 200 }, { signal }), [match, pay]);
  const [sel, setSel] = useState<Invoice | "new" | null>(null);
  const notice = useNotice();
  const t = useTable((r.data?.items ?? []) as unknown as Record<string, unknown>[], ["invoice_no", "vendor_name"], 10);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  return (
    <>
      {notice.node}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <SearchBox value={t.query} onChange={t.setQuery} placeholder="Search invoice number or vendor" />
          <div className="w-48"><SelectField label="Match" value={match} onChange={(v) => { setMatch(v); t.resetPage(); }} options={MATCH} placeholder="All" /></div>
          <div className="w-52"><SelectField label="Payment" value={pay} onChange={(v) => { setPay(v); t.resetPage(); }} options={PAY} placeholder="All" /></div>
        </div>
        {caps.invoiceMatch ? <Btn onClick={() => setSel("new")}><Plus className="h-4 w-4" aria-hidden="true" />Enter an invoice</Btn> : null}
      </div>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Vendor invoices" loading={r.loading} rows={t.view.rows as unknown as Invoice[]} rowKey={(i) => i.id} onRowClick={setSel}
        empty={<EmptyNote>{(r.data?.items.length ?? 0) === 0 ? "No invoices yet. Enter a vendor's invoice against its purchase order, then run the match." : "No invoice matches."}</EmptyNote>}
        columns={[{ key: "n", header: "Invoice", render: (i) => i.invoice_no }, { key: "v", header: "Vendor", render: (i) => i.vendor_name }, { key: "d", header: "Dated", hideOnMobile: true, render: (i) => day(i.invoice_date) }, { key: "u", header: "Due", hideOnMobile: true, render: (i) => day(i.due_date) },
          { key: "t", header: "Total", align: "right", render: (i) => formatInrFromPaise(i.total_paise) }, { key: "m", header: "Match", render: (i) => <Status value={i.match_status} /> }, { key: "p", header: "Payment", render: (i) => <Status value={i.payment_status} /> }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {sel === "new" ? <InvoiceForm onClose={() => setSel(null)} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : sel ? <InvoiceDetail inv={sel} caps={caps} onClose={() => setSel(null)} onChanged={() => r.reload()} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function InvoiceDetail({ inv, caps, onClose, onChanged, onDone }: { inv: Invoice; caps: Caps; onClose: () => void; onChanged: () => void; onDone: (m: string) => void }) {
  const [result, setResult] = useState<MatchResult | null>(null);
  const [live, setLive] = useState(inv);
  const [override, setOverride] = useState(""); const [ovErr, setOvErr] = useState("");
  const [bank, setBank] = useState(""); const [payDate, setPayDate] = useState(istToday());
  const a = useAction();
  const banks = useResource((signal) => (caps.payRelease ? api.procurement.banks({ signal }) : Promise.resolve([])), []);
  const bankList: BankAccount[] = Array.isArray(banks.data) ? banks.data : (banks.data?.items ?? []);
  async function runMatch(withOverride?: string) {
    if (withOverride !== undefined && withOverride.trim().length < 5) { setOvErr("Give a written reason of at least 5 characters."); return; }
    setOvErr("");
    const res = await a.run(() => api.procurement.matchInvoice({ invoice_id: inv.id, ...(withOverride ? { override_reason: withOverride.trim() } : {}) }));
    if (res) {
      setResult(res.match);
      const status = String((res as Record<string, unknown>).match_status ?? (res.match.passed ? "matched" : withOverride ? "override_approved" : "discrepancy"));
      setLive((x) => ({ ...x, match_status: status, payment_status: status === "matched" || status === "override_approved" ? "approved_for_payment" : x.payment_status }));
      onChanged();
    }
  }
  async function release() {
    if (!bank) { a.setError("Choose the bank account the payment is made from."); return; }
    const ok = await a.run(() => api.procurement.releasePayment(inv.id, { bank_account_id: bank, payment_date: payDate }));
    if (ok) onDone(`Payment of ${formatInrFromPaise(inv.total_paise)} for ${inv.invoice_no} released and posted to the books.`);
  }
  const canMatch = caps.invoiceMatch && ["pending", "discrepancy", "disputed"].includes(live.match_status);
  const canPay = caps.payRelease && live.payment_status === "approved_for_payment";
  return (
    <Modal title={inv.invoice_no} size="lg" onClose={onClose} description={`${inv.vendor_name} · dated ${day(inv.invoice_date)} · due ${day(inv.due_date)}`} footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}>
      <div className="space-y-5">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <div className="flex flex-wrap items-center gap-3 text-sm"><Status value={live.match_status} /><Status value={live.payment_status} /><span className="text-[#64748B]">Subtotal {formatInrFromPaise(inv.subtotal_paise)} + tax {formatInrFromPaise(inv.tax_paise)} = <strong className="text-[#14283F]">{formatInrFromPaise(inv.total_paise)}</strong></span></div>
        {!inv.po_id ? <Banner tone="warning">This invoice is not linked to a purchase order, so it cannot be matched.</Banner> : null}

        {canMatch && inv.po_id ? (
          <section className="space-y-3 rounded-lg border border-[#E2E8F0] p-4" aria-label="Three-way match">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="text-sm font-semibold text-[#14283F]">Three-way match</h4><p className="text-xs text-[#64748B]">Compares what was ordered, what was accepted at receipt, and what the vendor billed. Only a clean match, or a principal&apos;s written override, posts to the books.</p></div><Btn busy={a.busy} onClick={() => void runMatch()}><ScanSearch className="h-4 w-4" aria-hidden="true" />Run the match</Btn></div>
            {result ? (result.passed ? <Banner tone="success">Matched. The invoice is approved for payment and has been posted as a payable.</Banner> : (
              <div className="space-y-3">
                <Banner tone="error">Does not match. Variance {formatInrFromPaise(result.total_variance_paise)}. Nothing was posted.</Banner>
                {result.qty_discrepancies.length ? <DataTable caption="Quantity differences" rows={result.qty_discrepancies as Array<Record<string, unknown>>} rowKey={(d) => String(d.po_line_id)} empty={null} columns={[{ key: "i", header: "Item", render: (d) => String(d.item_name ?? "") }, { key: "o", header: "Ordered", align: "right", render: (d) => fmtQty(d.ordered_qty) }, { key: "a", header: "Accepted", align: "right", render: (d) => fmtQty(d.accepted_qty) }, { key: "b", header: "Billed", align: "right", render: (d) => fmtQty(d.billed_qty) }, { key: "r", header: "Why", hideOnMobile: true, render: (d) => String(d.reason ?? "") }]} /> : null}
                {result.price_discrepancies.length ? <DataTable caption="Price differences" rows={result.price_discrepancies as Array<Record<string, unknown>>} rowKey={(d) => String(d.po_line_id)} empty={null} columns={[{ key: "i", header: "Item", render: (d) => String(d.item_name ?? "") }, { key: "o", header: "Order price", align: "right", render: (d) => formatInrFromPaise(num(d.po_unit_price_paise)) }, { key: "b", header: "Billed price", align: "right", render: (d) => formatInrFromPaise(num(d.billed_unit_price_paise)) }, { key: "v", header: "Variance", align: "right", render: (d) => formatInrFromPaise(num(d.variance_paise)) }]} /> : null}
              </div>
            )) : null}
            {(result && !result.passed) || live.match_status === "discrepancy" ? (
              caps.poApprove ? (
                <div className="space-y-2 rounded-lg bg-slate-50 p-3">
                  <TextAreaField label="Principal override: why is this invoice acceptable as billed?" value={override} onChange={setOverride} error={ovErr} rows={2} maxLength={300} />
                  <Btn variant="secondary" busy={a.busy} onClick={() => void runMatch(override)}>Approve with override</Btn>
                </div>
              ) : <p className="text-xs text-[#64748B]">Only a principal can approve an invoice that does not match.</p>
            ) : null}
          </section>
        ) : null}

        {canPay ? (
          <section className="space-y-3 rounded-lg border border-[#E2E8F0] p-4" aria-label="Release payment">
            <h4 className="text-sm font-semibold text-[#14283F]">Release payment</h4>
            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField label="Pay from" value={bank} onChange={setBank} options={bankList.map((b) => ({ value: b.id, label: `${b.bank_name} · ${b.account_label}${b.account_number_last4 ? ` ••${b.account_number_last4}` : ""}` }))} placeholder={banks.loading ? "Loading…" : bankList.length ? "Choose an account" : "No bank account set up"} required />
              <TextField label="Payment date" type="date" value={payDate} onChange={setPayDate} required />
            </div>
            <Btn busy={a.busy} onClick={() => void release()}><Wallet className="h-4 w-4" aria-hidden="true" />Release {formatInrFromPaise(inv.total_paise)}</Btn>
            <p className="text-xs text-[#64748B]">Posts the payment to the books once. Releasing again does not pay twice.</p>
          </section>
        ) : live.payment_status === "paid" ? <Banner tone="success">Paid.</Banner> : null}
        <DocumentsPanel entityType="invoice" entityId={inv.id} canEdit={caps.invoiceMatch} />
      </div>
    </Modal>
  );
}

interface BillLine { po_line_id: string; name: string; qty: string; price: string }

function InvoiceForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const vendors = useVendors();
  const orders = useResource((signal) => api.procurement.orders({ limit: 200 }, { signal }), []);
  const [d, setD] = useState({ vendor_id: "", po_id: "", invoice_no: "", invoice_date: istToday(), due_date: "", subtotal: "", tax: "0" });
  const [lines, setLines] = useState<BillLine[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const a = useAction();
  const set = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  const poOptions = (orders.data?.items ?? []).filter((o) => (!d.vendor_id || o.vendor_id === d.vendor_id) && ["approved", "partially_received", "fully_received", "closed"].includes(o.status));
  function pickPo(id: string) {
    const po = orders.data?.items.find((o) => o.id === id);
    setD((s) => ({ ...s, po_id: id, vendor_id: po?.vendor_id ?? s.vendor_id }));
    setLines(po ? po.lines.filter((l) => num(l.accepted_qty) > 0).map((l) => ({ po_line_id: l.id, name: l.item_name, qty: String(l.accepted_qty), price: String(l.unit_price_paise / 100) })) : []);
  }
  const billed = lines.reduce((s, l) => s + Math.round(num(l.qty) * (parseRupeesToPaise(l.price) ?? 0)), 0);
  const subtotal = parseRupeesToPaise(d.subtotal), tax = d.tax.trim() === "" || d.tax.trim() === "0" ? 0 : parseRupeesToPaise(d.tax);
  async function submit() {
    const e: string[] = [];
    if (!d.vendor_id) e.push("Choose the vendor.");
    if (!d.po_id) e.push("Choose the purchase order this invoice is against (needed for matching).");
    if (!d.invoice_no.trim()) e.push("Enter the vendor's invoice number.");
    if (!d.invoice_date) e.push("Enter the invoice date.");
    if (!d.due_date) e.push("Enter the due date."); else if (d.due_date < d.invoice_date) e.push("The due date cannot be before the invoice date.");
    if (subtotal === null) e.push("Enter the subtotal like 12500 or 12500.50.");
    if (tax === null) e.push("Enter the tax amount, or 0.");
    if (lines.length === 0 && d.po_id) e.push("No goods have been accepted on this order yet, so there is nothing to bill.");
    for (const [i, l] of lines.entries()) { if (!(Number(l.qty) > 0)) e.push(`Line ${i + 1}: billed quantity must be above zero (remove the line if it is not billed).`); if (parseRupeesToPaise(l.price) === null) e.push(`Line ${i + 1}: enter the billed price.`); }
    setErrors([...new Set(e)]); if (e.length) return;
    const res = await a.run(() => api.procurement.createInvoice({ vendor_id: d.vendor_id, po_id: d.po_id, invoice_no: d.invoice_no.trim(), invoice_date: d.invoice_date, due_date: d.due_date, subtotal_paise: subtotal!, tax_paise: tax!, total_paise: subtotal! + tax!, lines: lines.map((l) => ({ po_line_id: l.po_line_id, billed_qty: Number(l.qty), unit_price_paise: parseRupeesToPaise(l.price)! })) }));
    if (res) onDone("Invoice entered. Open it to run the three-way match.");
  }
  return (
    <Modal title="Enter a vendor invoice" size="xl" onClose={onClose} description="Billed lines start from what was accepted. Lower them if the vendor billed less." footer={<><span className="mr-auto text-sm text-[#64748B]">Lines {formatInrFromPaise(billed)} · total {formatInrFromPaise((subtotal ?? 0) + (tax ?? 0))}</span><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Save invoice</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {errors.length ? <Banner tone="error"><ul className="list-disc pl-4">{errors.map((x) => <li key={x}>{x}</li>)}</ul></Banner> : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField label="Vendor" value={d.vendor_id} onChange={(v) => { set("vendor_id")(v); setD((s) => ({ ...s, po_id: "" })); setLines([]); }} options={vendorOptions(vendors.data?.items)} placeholder="Choose a vendor" required />
          <SelectField label="Purchase order" value={d.po_id} onChange={pickPo} options={poOptions.map((o) => ({ value: o.id, label: `${o.po_no} · ${o.vendor_name} · ${formatInrFromPaise(o.total_paise)}` }))} placeholder="Choose the order" required />
          <TextField label="Vendor's invoice no." value={d.invoice_no} onChange={set("invoice_no")} required maxLength={60} />
          <TextField label="Invoice date" type="date" value={d.invoice_date} onChange={set("invoice_date")} required />
          <TextField label="Due date" type="date" value={d.due_date} onChange={set("due_date")} required />
          <div className="grid grid-cols-2 gap-3"><TextField label="Subtotal (₹)" value={d.subtotal} onChange={set("subtotal")} inputMode="decimal" required /><TextField label="Tax (₹)" value={d.tax} onChange={set("tax")} inputMode="decimal" /></div>
        </div>
        {lines.length ? (
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-[#14283F]">Billed lines</h4>
            {lines.map((l, i) => (
              <div key={l.po_line_id} className="grid items-end gap-3 rounded-lg border border-[#E2E8F0] p-3 sm:grid-cols-6">
                <p className="text-sm font-medium text-[#14283F] sm:col-span-3">{l.name}</p>
                <TextField label="Billed qty" value={l.qty} onChange={(v) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, qty: v } : x)))} inputMode="decimal" />
                <TextField label="Price each (₹)" value={l.price} onChange={(v) => setLines((ls) => ls.map((x, k) => (k === i ? { ...x, price: v } : x)))} inputMode="decimal" />
                <Btn variant="ghost" small onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}>Not billed</Btn>
              </div>
            ))}
          </div>
        ) : d.po_id ? <Banner tone="warning">Nothing has been accepted on this order yet.</Banner> : null}
      </div>
    </Modal>
  );
}
