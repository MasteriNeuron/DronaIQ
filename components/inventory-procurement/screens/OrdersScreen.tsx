"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { formatInrFromPaise } from "@/lib/portal/format";
import { parseRupeesToPaise } from "@/lib/admin/format";
import { fmtQty, isOwnRequest, labelFor, num, outstandingQty } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { CampusField, useCampusChoice } from "../CampusField";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, SearchBox, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, useTable, day } from "../kit";
import { useVendors, vendorOptions } from "../lookups";
import type { Caps, PurchaseOrder } from "../types";
import { DocumentsPanel } from "./DocumentsPanel";

const STATUS = ["pending_approval", "approved", "partially_received", "fully_received", "closed", "cancelled"].map((v) => ({ value: v, label: labelFor(v) }));

export function OrdersScreen({ caps }: { caps: Caps }) {
  const params = useSearchParams();
  const [status, setStatus] = useState("");
  const r = useResource((signal) => api.procurement.orders({ status: status || undefined, limit: 200 }, { signal }), [status]);
  const [sel, setSel] = useState<PurchaseOrder | "new" | null>(params.get("indent") ? "new" : null);
  const notice = useNotice();
  const t = useTable((r.data?.items ?? []) as unknown as Record<string, unknown>[], ["po_no", "vendor_name"], 10);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  return (
    <>
      {notice.node}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3"><SearchBox value={t.query} onChange={t.setQuery} placeholder="Search order number or vendor" /><div className="w-52"><SelectField label="Status" value={status} onChange={(v) => { setStatus(v); t.resetPage(); }} options={STATUS} placeholder="All" /></div></div>
        {caps.poCreate ? <Btn onClick={() => setSel("new")}><Plus className="h-4 w-4" aria-hidden="true" />New purchase order</Btn> : null}
      </div>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Purchase orders" loading={r.loading} rows={t.view.rows as unknown as PurchaseOrder[]} rowKey={(o) => o.id} onRowClick={setSel}
        empty={<EmptyNote>{(r.data?.items.length ?? 0) === 0 ? "No purchase orders yet. Once a quotation is selected, create the order here." : "No order matches."}</EmptyNote>}
        columns={[{ key: "n", header: "Order", render: (o) => o.po_no }, { key: "v", header: "Vendor", render: (o) => o.vendor_name }, { key: "w", header: "Created", hideOnMobile: true, render: (o) => day(o.created_at) }, { key: "e", header: "Expected", hideOnMobile: true, render: (o) => day(o.expected_delivery_on) },
          { key: "t", header: "Total", align: "right", render: (o) => formatInrFromPaise(o.total_paise) }, { key: "p", header: "Received", align: "right", render: (o) => `${fmtQty(o.lines.reduce((s, l) => s + num(l.accepted_qty), 0))}/${fmtQty(o.lines.reduce((s, l) => s + num(l.ordered_qty), 0))}` }, { key: "s", header: "Status", render: (o) => <Status value={o.status} /> }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {sel === "new" ? <OrderForm indentId={params.get("indent") ?? ""} onClose={() => setSel(null)} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : sel ? <OrderDetail po={sel} caps={caps} onClose={() => setSel(null)} onDone={(m) => { setSel(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function OrderDetail({ po, caps, onClose, onDone }: { po: PurchaseOrder; caps: Caps; onClose: () => void; onDone: (m: string) => void }) {
  const [override, setOverride] = useState(""); const [needOverride, setNeed] = useState(false);
  const a = useAction();
  const own = isOwnRequest(po.created_by, caps.userId);
  async function approve() {
    const ok = await a.run(() => api.procurement.approveOrder(po.id, override.trim() ? { budget_override_reason: override.trim() } : {}));
    if (ok) onDone(`${po.po_no} approved. The vendor can now deliver and goods can be received.`);
  }
  const shortfall = a.error.includes("budget");
  return (
    <Modal title={po.po_no} size="lg" onClose={onClose} description={`${po.vendor_name} · created ${day(po.created_at)}`} footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}>
      <div className="space-y-5">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <div className="flex flex-wrap items-center gap-3 text-sm"><Status value={po.status} /><span className="text-[#64748B]">Subtotal {formatInrFromPaise(po.subtotal_paise)} + tax {formatInrFromPaise(po.tax_paise)} = <strong className="text-[#14283F]">{formatInrFromPaise(po.total_paise)}</strong></span>{po.expected_delivery_on ? <span className="text-[#64748B]">Expected {day(po.expected_delivery_on)}</span> : null}</div>
        <DataTable caption="Order lines" rows={po.lines} rowKey={(l) => l.id} empty={null}
          columns={[{ key: "i", header: "Item", render: (l) => <span>{l.item_name}{l.item_code ? <span className="block text-xs text-[#64748B]">{l.item_code}</span> : null}</span> }, { key: "o", header: "Ordered", align: "right", render: (l) => `${fmtQty(l.ordered_qty)} ${l.unit}` },
            { key: "a", header: "Accepted", align: "right", render: (l) => fmtQty(l.accepted_qty) }, { key: "x", header: "Still due", align: "right", render: (l) => <span className={outstandingQty(l) > 0 && po.status !== "pending_approval" ? "font-semibold text-[#b45309]" : ""}>{fmtQty(outstandingQty(l))}</span> },
            { key: "p", header: "Price", align: "right", hideOnMobile: true, render: (l) => `${formatInrFromPaise(l.unit_price_paise)}${l.tax_rate_bps ? ` + ${l.tax_rate_bps / 100}%` : ""}` }, { key: "t", header: "Total", align: "right", render: (l) => formatInrFromPaise(l.line_total_paise) }]} />
        <p className="text-xs text-[#64748B]">&ldquo;Still due&rdquo; counts only <em>accepted</em> goods. A rejected delivery stays due until a replacement is accepted.</p>
        {po.status === "pending_approval" ? (
          caps.poApprove ? (own ? <Banner tone="warning">You created this order, so a different principal has to approve it.</Banner> : (
            <div className="space-y-3 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-3">
              {(needOverride || shortfall) ? <TextAreaField label="Budget override reason" value={override} onChange={setOverride} rows={2} maxLength={300} hint="Required when the budget does not cover this order. Kept on the record." required /> : null}
              <div className="flex flex-wrap items-center gap-2"><Btn busy={a.busy} onClick={() => void approve()}>Approve order</Btn>{!needOverride && !shortfall ? <Btn variant="ghost" small onClick={() => setNeed(true)}>Approve over budget…</Btn> : null}</div>
              <p className="text-xs text-[#64748B]">Approving checks the vendor is approved and commits the money against the budget.</p>
            </div>
          )) : <Banner tone="info">Waiting for a principal to approve.</Banner>
        ) : null}
        <DocumentsPanel entityType="purchase_order" entityId={po.id} canEdit={caps.indent || caps.invoiceMatch || caps.grn} />
      </div>
    </Modal>
  );
}

interface Line { name: string; code: string; qty: string; unit: string; price: string; taxPct: string }
const emptyLine = (): Line => ({ name: "", code: "", qty: "", unit: "pcs", price: "", taxPct: "0" });

function OrderForm({ indentId, onClose, onDone }: { indentId: string; onClose: () => void; onDone: (m: string) => void }) {
  const campus = useCampusChoice();
  const vendors = useVendors();
  const indents = useResource((signal) => api.procurement.indents({ status: "approved", limit: 200 }, { signal }), []);
  const [indent, setIndent] = useState(indentId); const [vendorId, setVendorId] = useState(""); const [expected, setExpected] = useState("");
  const [lines, setLines] = useState<Line[]>([emptyLine()]);
  const [errors, setErrors] = useState<string[]>([]);
  const a = useAction();
  const upd = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  function fromIndent(id: string) {
    setIndent(id);
    const ind = indents.data?.items.find((x) => x.id === id);
    if (ind) setLines(ind.lines.map((l) => ({ name: l.item_name, code: l.item_code ?? "", qty: String(l.quantity), unit: l.unit, price: l.estimated_unit_price_paise ? String(l.estimated_unit_price_paise / 100) : "", taxPct: "0" })));
  }
  const sub = lines.reduce((s, l) => s + Math.round(num(l.qty) * (parseRupeesToPaise(l.price) ?? 0)), 0);
  const tax = lines.reduce((s, l) => s + Math.round((Math.round(num(l.qty) * (parseRupeesToPaise(l.price) ?? 0)) * num(l.taxPct)) / 100), 0);
  async function submit() {
    const e: string[] = [];
    if (!vendorId) e.push("Choose the vendor.");
    if (!indent && campus.missing) e.push("Choose the campus this order is for.");
    const out = lines.map((l, i) => {
      const paise = parseRupeesToPaise(l.price) ?? (l.price.trim() === "0" ? 0 : null);
      if (!l.name.trim()) e.push(`Line ${i + 1}: enter the item name.`);
      if (!(Number(l.qty) > 0)) e.push(`Line ${i + 1}: enter a quantity above zero.`);
      if (paise === null) e.push(`Line ${i + 1}: enter the price like 125 or 125.50.`);
      const tax = Number(l.taxPct); if (!(tax >= 0 && tax <= 28)) e.push(`Line ${i + 1}: tax is 0 to 28 percent.`);
      return { item_name: l.name.trim(), ...(l.code.trim() ? { item_code: l.code.trim() } : {}), ordered_qty: Number(l.qty), unit: l.unit.trim() || "pcs", unit_price_paise: paise ?? 0, tax_rate_bps: Math.round((Number.isFinite(tax) ? tax : 0) * 100) };
    });
    setErrors([...new Set(e)]); if (e.length) return;
    const res = await a.run(() => api.procurement.createOrder({ ...(indent ? {} : campus.payload), vendor_id: vendorId, ...(indent ? { indent_id: indent } : {}), ...(expected ? { expected_delivery_on: expected } : {}), lines: out }));
    if (res) onDone("Purchase order created and sent for approval.");
  }
  return (
    <Modal title="New purchase order" size="xl" onClose={onClose} description="Needs an approved vendor. A different principal approves the order." footer={<><span className="mr-auto text-sm text-[#64748B]">{formatInrFromPaise(sub)} + tax {formatInrFromPaise(tax)} = <strong className="text-[#14283F]">{formatInrFromPaise(sub + tax)}</strong></span><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Create and send for approval</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {errors.length ? <Banner tone="error"><ul className="list-disc pl-4">{errors.map((x) => <li key={x}>{x}</li>)}</ul></Banner> : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <SelectField label="From indent (optional)" value={indent} onChange={fromIndent} options={(indents.data?.items ?? []).map((i) => ({ value: i.id, label: `${i.indent_no} · ${i.department_name}` }))} placeholder="Not from an indent" hint="Copies its lines; edit as needed." />
          <SelectField label="Vendor" value={vendorId} onChange={setVendorId} options={vendorOptions(vendors.data?.items, true)} placeholder="Choose an approved vendor" required />
          <TextField label="Expected delivery" type="date" value={expected} onChange={setExpected} />
          {indent ? <p className="self-end text-xs text-[#64748B]">The order is for the same campus as its indent.</p> : <CampusField choice={campus} />}
        </div>
        <div className="space-y-3">
          {lines.map((l, i) => (
            <fieldset key={i} className="rounded-lg border border-[#E2E8F0] p-3"><legend className="px-1 text-xs font-semibold text-[#64748B]">Line {i + 1}</legend>
              <div className="grid gap-3 sm:grid-cols-6">
                <div className="sm:col-span-3"><TextField label="Item name" value={l.name} onChange={(v) => upd(i, { name: v })} required maxLength={160} /></div>
                <TextField label="Code" value={l.code} onChange={(v) => upd(i, { code: v })} maxLength={40} />
                <TextField label="Quantity" value={l.qty} onChange={(v) => upd(i, { qty: v })} inputMode="decimal" required />
                <TextField label="Unit" value={l.unit} onChange={(v) => upd(i, { unit: v })} maxLength={20} />
                <div className="sm:col-span-2"><TextField label="Price each (₹)" value={l.price} onChange={(v) => upd(i, { price: v })} inputMode="decimal" required /></div>
                <TextField label="Tax %" value={l.taxPct} onChange={(v) => upd(i, { taxPct: v })} inputMode="decimal" />
                <div className="flex items-end"><Btn variant="ghost" small disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))} aria-label={`Remove line ${i + 1}`}><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove</Btn></div>
              </div>
            </fieldset>
          ))}
          <Btn variant="secondary" small disabled={lines.length >= 100} onClick={() => setLines((ls) => [...ls, emptyLine()])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add a line</Btn>
        </div>
      </div>
    </Modal>
  );
}
