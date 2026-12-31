"use client";

import Link from "next/link";
import { useState } from "react";
import { PackagePlus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { istToday } from "@/lib/admin/format";
import { checkGrnDraft, fmtQty, labelFor, newIdempotencyKey, outstandingQty, type GrnLineDraft } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, SearchBox, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, useTable, day } from "../kit";
import { locationOptions, useLocations } from "../lookups";
import type { Caps, Grn, PurchaseOrder } from "../types";
import { DocumentsPanel } from "./DocumentsPanel";

export function ReceiptsScreen({ caps }: { caps: Caps }) {
  const [poId, setPoId] = useState("");
  const orders = useResource((signal) => api.procurement.orders({ limit: 200 }, { signal }), []);
  const grns = useResource((signal) => api.procurement.grns({ po_id: poId || undefined, limit: 200 }, { signal }), [poId]);
  const [sel, setSel] = useState<Grn | "new" | null>(null);
  const notice = useNotice();
  const t = useTable((grns.data?.items ?? []) as unknown as Record<string, unknown>[], ["grn_no", "po_no", "vendor_name", "delivery_challan_no"], 10);
  return (
    <>
      {notice.node}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3"><SearchBox value={t.query} onChange={t.setQuery} placeholder="Search receipt, order, vendor, challan" /><div className="w-64"><SelectField label="Order" value={poId} onChange={(v) => { setPoId(v); t.resetPage(); }} options={(orders.data?.items ?? []).filter((o) => o.status !== "pending_approval").map((o) => ({ value: o.id, label: `${o.po_no} · ${o.vendor_name}` }))} placeholder="All orders" /></div></div>
        {caps.grn ? <Btn onClick={() => setSel("new")}><PackagePlus className="h-4 w-4" aria-hidden="true" />Record a receipt</Btn> : null}
      </div>
      {grns.error ? <PortalErrorState compact message={grns.error} onRetry={grns.reload} retrying={grns.loading} /> : null}
      <DataTable caption="Goods receipts" loading={grns.loading} rows={t.view.rows as unknown as Grn[]} rowKey={(g) => g.id} onRowClick={setSel}
        empty={<EmptyNote>{(grns.data?.items.length ?? 0) === 0 ? "No goods received yet. Record a receipt when a delivery arrives against an approved order." : "No receipt matches."}</EmptyNote>}
        columns={[{ key: "n", header: "Receipt", render: (g) => g.grn_no }, { key: "o", header: "Order", render: (g) => <span>{g.po_no}<span className="block text-xs text-[#64748B]">{g.vendor_name}</span></span> }, { key: "d", header: "Received", render: (g) => day(g.received_on) },
          { key: "a", header: "Accepted", align: "right", render: (g) => fmtQty(g.lines.reduce((s, l) => s + l.accepted_qty, 0)) }, { key: "r", header: "Rejected", align: "right", render: (g) => { const n = g.lines.reduce((s, l) => s + l.rejected_qty, 0); return <span className={n > 0 ? "font-semibold text-[#DC2626]" : ""}>{fmtQty(n)}</span>; } },
          { key: "c", header: "Challan", hideOnMobile: true, render: (g) => g.delivery_challan_no ?? "—" }, { key: "s", header: "Inspection", render: (g) => <Status value={g.inspection_status} /> }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {sel === "new" ? <ReceiptForm orders={(orders.data?.items ?? []).filter((o) => ["approved", "partially_received"].includes(o.status))} presetPo={poId} onClose={() => setSel(null)} onDone={() => { grns.reload(); orders.reload(); }} onFinish={(m) => { setSel(null); notice.say(m); }} />
        : sel ? <ReceiptDetail grn={sel} caps={caps} onClose={() => setSel(null)} /> : null}
    </>
  );
}

function ReceiptDetail({ grn, caps, onClose }: { grn: Grn; caps: Caps; onClose: () => void }) {
  const toCap = grn.lines.some((l) => l.accepted_qty >= 1 && l.capitalized_units < Math.floor(l.accepted_qty));
  return (
    <Modal title={grn.grn_no} size="lg" onClose={onClose} description={`${grn.po_no} · ${grn.vendor_name} · received ${day(grn.received_on)}`} footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2 text-sm"><Status value={grn.inspection_status} />{grn.delivery_challan_no ? <span className="text-[#64748B]">Challan {grn.delivery_challan_no}</span> : null}</div>
        {grn.notes ? <p className="text-sm text-[#64748B]">{grn.notes}</p> : null}
        <DataTable caption="Receipt lines" rows={grn.lines} rowKey={(l) => l.id} empty={null}
          columns={[{ key: "i", header: "Item", render: (l) => <span>{l.item_name}{l.item_code ? <span className="block text-xs text-[#64748B]">{l.item_code}</span> : null}</span> }, { key: "r", header: "Received", align: "right", render: (l) => fmtQty(l.received_qty) }, { key: "a", header: "Accepted", align: "right", render: (l) => fmtQty(l.accepted_qty) },
            { key: "x", header: "Rejected", align: "right", render: (l) => l.rejected_qty > 0 ? <span className="text-[#DC2626]">{fmtQty(l.rejected_qty)}<span className="block max-w-[10rem] text-xs text-[#64748B]">{l.rejection_reason}</span></span> : "0" },
            { key: "s", header: "Stock", render: (l) => <span><Status value={l.stock_status} label={l.stock_status === "stocked" ? "Stocked in" : "Not stocked"} />{l.stock_status !== "stocked" && l.stock_reason ? <span className="mt-0.5 block text-xs text-[#64748B]">{labelFor(l.stock_reason)}</span> : null}</span> },
            { key: "c", header: "Assets", hideOnMobile: true, render: (l) => (l.capitalized_units > 0 ? `${l.capitalized_units} registered` : "—") }]} />
        {toCap && (caps.invWrite || caps.invoiceMatch) ? <Link href="/portal/principal/assets/capitalize" className="inline-flex text-sm font-medium text-[#167C80] hover:underline">Some accepted units are not in the asset register yet. Capitalise them →</Link> : null}
        <DocumentsPanel entityType="grn" entityId={grn.id} canEdit={caps.grn || caps.invoiceMatch} />
      </div>
    </Modal>
  );
}

interface Result { grn_no?: string; po_status?: string; accepted_qty?: number; rejected_qty?: number; replayed?: boolean; stock_report?: Array<{ po_line_id: string; stock_status: string; stock_reason?: string }> }

function ReceiptForm({ orders, presetPo, onClose, onDone, onFinish }: { orders: PurchaseOrder[]; presetPo: string; onClose: () => void; onDone: () => void; onFinish: (m: string) => void }) {
  const locs = useLocations();
  const [poId, setPoId] = useState(orders.some((o) => o.id === presetPo) ? presetPo : "");
  const [received, setReceived] = useState(istToday()); const [challan, setChallan] = useState(""); const [locId, setLocId] = useState(""); const [notes, setNotes] = useState("");
  const [drafts, setDrafts] = useState<Record<string, GrnLineDraft>>({});
  const [errors, setErrors] = useState<string[]>([]);
  const [key] = useState(() => newIdempotencyKey("grn"));
  const [result, setResult] = useState<Result | null>(null);
  const a = useAction();
  const po = orders.find((o) => o.id === poId);
  const outstanding = new Map((po?.lines ?? []).map((l) => [l.id, outstandingQty(l)]));
  const draft = (id: string): GrnLineDraft => drafts[id] ?? { po_line_id: id, received_qty: "", accepted_qty: "", rejected_qty: "", rejection_reason: "" };
  const upd = (id: string, patch: Partial<GrnLineDraft>) => setDrafts((d) => ({ ...d, [id]: { ...draft(id), ...patch } }));
  async function submit() {
    if (!po) { setErrors(["Choose the purchase order."]); return; }
    if (!received) { setErrors(["Enter the date the goods arrived."]); return; }
    const chk = checkGrnDraft((po.lines).map((l) => draft(l.id)), outstanding);
    setErrors(chk.errors); if (!chk.ok) return;
    const res = await a.run(() => api.procurement.recordGrn({ po_id: po.id, received_on: received, idempotency_key: key, ...(challan.trim() ? { delivery_challan_no: challan.trim() } : {}), ...(notes.trim() ? { notes: notes.trim() } : {}), ...(locId ? { location_id: locId } : {}), lines: chk.lines }));
    if (res) { setResult(res as Result); onDone(); }
  }
  if (result) {
    const stocked = (result.stock_report ?? []).filter((r) => r.stock_status === "stocked").length;
    return (
      <Modal title={`Receipt ${result.grn_no ?? ""} recorded`} size="md" onClose={() => onFinish(`Receipt ${result.grn_no ?? ""} recorded.`)} footer={<Btn onClick={() => onFinish(`Receipt ${result.grn_no ?? ""} recorded.`)}>Done</Btn>}>
        <div className="space-y-3">
          {result.replayed ? <Banner tone="info">This receipt had already been recorded. Nothing was added twice.</Banner> : <Banner tone="success">Recorded. {fmtQty(result.accepted_qty)} accepted{(result.rejected_qty ?? 0) > 0 ? `, ${fmtQty(result.rejected_qty)} rejected` : ""}.</Banner>}
          <p className="text-sm text-[#14283F]">Order status: <Status value={result.po_status} /></p>
          {result.po_status === "partially_received" ? <p className="text-sm text-[#64748B]">The order stays open until the outstanding quantity (including any replacement for rejected goods) is accepted.</p> : null}
          <p className="text-sm text-[#64748B]">{stocked} line{stocked === 1 ? "" : "s"} stocked into inventory automatically. Lines not linked to a stock item are not counted in stock.</p>
        </div>
      </Modal>
    );
  }
  return (
    <Modal title="Record a goods receipt" size="xl" onClose={onClose} description="Record what arrived against an approved order. Rejected goods are not accepted, not stocked and not billable; the order stays open for a replacement." footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Record receipt</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {errors.length ? <Banner tone="error"><ul className="list-disc pl-4">{errors.map((x) => <li key={x}>{x}</li>)}</ul></Banner> : null}
        <div className="grid gap-4 sm:grid-cols-4">
          <div className="sm:col-span-2"><SelectField label="Purchase order" value={poId} onChange={(v) => { setPoId(v); setDrafts({}); }} options={orders.map((o) => ({ value: o.id, label: `${o.po_no} · ${o.vendor_name}` }))} placeholder={orders.length ? "Choose an order" : "No approved order is waiting for goods"} required /></div>
          <TextField label="Received on" type="date" value={received} onChange={setReceived} required />
          <TextField label="Delivery challan no." value={challan} onChange={setChallan} maxLength={60} />
          <SelectField label="Store location" value={locId} onChange={setLocId} options={locationOptions(locs.data?.items)} placeholder="Default location" hint="For lines linked to a stock item." />
        </div>
        {po ? (
          <div className="space-y-3">
            {po.lines.map((l) => {
              const d = draft(l.id), due = outstanding.get(l.id) ?? 0;
              return (
                <fieldset key={l.id} className="rounded-lg border border-[#E2E8F0] p-3">
                  <legend className="px-1 text-sm font-semibold text-[#14283F]">{l.item_name}{l.item_code ? <span className="font-normal text-[#64748B]"> · {l.item_code}</span> : null}</legend>
                  <p className="mb-2 text-xs text-[#64748B]">Ordered {fmtQty(l.ordered_qty)} {l.unit} · accepted so far {fmtQty(l.accepted_qty)} · <span className={due > 0 ? "font-semibold text-[#b45309]" : ""}>still due {fmtQty(due)}</span>{l.inventory_item_id ? " · stocked in automatically" : " · not a stock item"}</p>
                  <div className="grid gap-3 sm:grid-cols-6">
                    <TextField label="Received" value={d.received_qty} onChange={(v) => upd(l.id, { received_qty: v })} inputMode="decimal" />
                    <TextField label="Accepted" value={d.accepted_qty} onChange={(v) => upd(l.id, { accepted_qty: v })} inputMode="decimal" />
                    <TextField label="Rejected" value={d.rejected_qty} onChange={(v) => upd(l.id, { rejected_qty: v })} inputMode="decimal" />
                    <div className="sm:col-span-2"><TextField label="Reason for rejection" value={d.rejection_reason} onChange={(v) => upd(l.id, { rejection_reason: v })} maxLength={300} /></div>
                    <div className="flex items-end"><Btn variant="secondary" small disabled={due <= 0} onClick={() => upd(l.id, { received_qty: String(due), accepted_qty: String(due), rejected_qty: "0", rejection_reason: "" })}>Accept all due</Btn></div>
                  </div>
                </fieldset>
              );
            })}
            <TextAreaField label="Notes" value={notes} onChange={setNotes} rows={2} maxLength={500} />
          </div>
        ) : <p className="text-sm text-[#64748B]">Choose an order to see what is still due.</p>}
      </div>
    </Modal>
  );
}
