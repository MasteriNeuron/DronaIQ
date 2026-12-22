"use client";

import { useState } from "react";
import { ArrowLeftRight, Plus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { fmtQty, labelFor } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, Panel, SearchBox, SelectField, TextAreaField, TextField, useAction, useNotice, useResource, useTable, when } from "../kit";
import { itemOptions, locationOptions, useItems, useLocations } from "../lookups";
import type { Caps, Movement, Transfer } from "../types";

const TYPES = [{ value: "stock_in", label: "Stock in (receipt)" }, { value: "issue", label: "Issue to a department" }, { value: "return_to_store", label: "Return to store" }];
const FILTER_TYPES = [...TYPES, { value: "adjustment_in", label: "Adjustment in" }, { value: "adjustment_out", label: "Adjustment out" }, { value: "damaged_writeoff", label: "Damaged write-off" }];

export function MovementsScreen({ caps }: { caps: Caps }) {
  const items = useItems(); const locs = useLocations();
  const [itemId, setItemId] = useState(""); const [type, setType] = useState("");
  const mv = useResource((signal) => api.inventory.movements({ item_id: itemId || undefined, txn_type: type || undefined }, { signal }), [itemId, type]);
  const tr = useResource((signal) => api.inventory.transfers(itemId || undefined, { signal }), [itemId]);
  const [form, setForm] = useState<"move" | "transfer" | null>(null);
  const notice = useNotice();
  const itemName = new Map((items.data?.items ?? []).map((i) => [i.id, `${i.name}`]));
  const locName = new Map((locs.data?.items ?? []).map((l) => [l.id, l.code]));
  const t = useTable((mv.data?.items ?? []) as unknown as Record<string, unknown>[], ["reference_no", "department_name", "notes", "txn_type"], 10);
  const tt = useTable((tr.data?.items ?? []) as unknown as Record<string, unknown>[], ["reference_no", "notes"], 5);
  const reload = () => { mv.reload(); tr.reload(); items.reload(); };
  return (
    <>
      {notice.node}
      {caps.invWrite ? <div className="flex flex-wrap gap-2"><Btn onClick={() => setForm("move")}><Plus className="h-4 w-4" aria-hidden="true" />Record movement</Btn><Btn variant="secondary" onClick={() => setForm("transfer")}><ArrowLeftRight className="h-4 w-4" aria-hidden="true" />Transfer between locations</Btn></div> : null}
      <p className="text-sm text-[#64748B]">Corrections such as a count difference or damaged goods are not recorded here. Request them under <span className="font-medium text-[#14283F]">Adjustments</span> so a second person approves them.</p>
      <div className="flex flex-wrap items-end gap-3">
        <SearchBox value={t.query} onChange={(v) => { t.setQuery(v); tt.setQuery(v); }} placeholder="Search reference, department" />
        <div className="w-60"><SelectField label="Item" value={itemId} onChange={(v) => { setItemId(v); t.resetPage(); }} options={itemOptions(items.data?.items, false)} placeholder="All items" /></div>
        <div className="w-52"><SelectField label="Type" value={type} onChange={(v) => { setType(v); t.resetPage(); }} options={FILTER_TYPES} placeholder="All types" /></div>
      </div>
      <Panel title="Stock movements" description="Newest first. The balance columns show the item's total before and after.">
        {mv.error ? <PortalErrorState compact message={mv.error} onRetry={mv.reload} retrying={mv.loading} /> : null}
        <DataTable caption="Stock movements" loading={mv.loading} rows={t.view.rows as unknown as Movement[]} rowKey={(m) => m.id}
          empty={<EmptyNote>{(mv.data?.items.length ?? 0) === 0 ? "No movements recorded for this selection." : "Nothing matches your search."}</EmptyNote>}
          columns={[{ key: "w", header: "When", render: (m) => when(m.created_at) }, { key: "i", header: "Item", render: (m) => itemName.get(m.item_id) ?? "—" }, { key: "t", header: "Type", render: (m) => labelFor(m.txn_type) },
            { key: "q", header: "Qty", align: "right", render: (m) => fmtQty(m.quantity) }, { key: "b", header: "Balance", align: "right", hideOnMobile: true, render: (m) => `${fmtQty(m.qty_before)} → ${fmtQty(m.qty_after)}` },
            { key: "d", header: "Department", hideOnMobile: true, render: (m) => m.department_name ?? "—" }, { key: "r", header: "Reference", render: (m) => m.reference_no ?? "—" }]} />
        <Pager p={t.view} onPage={t.setPage} />
      </Panel>
      <Panel title="Transfers between locations" description="A transfer moves stock; the item's total does not change.">
        {tr.error ? <PortalErrorState compact message={tr.error} onRetry={tr.reload} retrying={tr.loading} /> : null}
        <DataTable caption="Stock transfers" loading={tr.loading} rows={tt.view.rows as unknown as Transfer[]} rowKey={(x) => x.id} empty={<EmptyNote>No transfers yet.</EmptyNote>}
          columns={[{ key: "w", header: "When", render: (x) => when(x.created_at) }, { key: "i", header: "Item", render: (x) => itemName.get(x.item_id) ?? "—" }, { key: "f", header: "From → to", render: (x) => `${locName.get(x.from_location_id) ?? "?"} → ${locName.get(x.to_location_id) ?? "?"}` },
            { key: "q", header: "Qty", align: "right", render: (x) => fmtQty(x.quantity) }, { key: "r", header: "Reference", hideOnMobile: true, render: (x) => x.reference_no ?? "—" }]} />
        <Pager p={tt.view} onPage={tt.setPage} />
      </Panel>
      {form === "move" ? <MoveForm onClose={() => setForm(null)} onDone={(m) => { setForm(null); notice.say(m); reload(); }} /> : null}
      {form === "transfer" ? <TransferForm onClose={() => setForm(null)} onDone={(m) => { setForm(null); notice.say(m); reload(); }} /> : null}
    </>
  );
}

function MoveForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const items = useItems(); const locs = useLocations();
  const [d, setD] = useState({ item_id: "", txn_type: "issue", quantity: "", location_id: "", department_name: "", reference_no: "", notes: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const set = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  const item = items.data?.items.find((i) => i.id === d.item_id);
  async function submit() {
    const x: Record<string, string> = {};
    if (!d.item_id) x.item_id = "Choose an item.";
    if (!(Number(d.quantity) > 0)) x.quantity = "Enter a quantity above zero.";
    if (d.txn_type === "issue" && !d.department_name.trim()) x.department_name = "Say which department the stock goes to.";
    setErr(x); if (Object.keys(x).length) return;
    const res = await a.run(() => api.inventory.recordMovement({ item_id: d.item_id, txn_type: d.txn_type, quantity: Number(d.quantity), location_id: d.location_id || null, department_name: d.department_name.trim() || null, reference_no: d.reference_no.trim() || null, notes: d.notes.trim() || null }));
    if (res) onDone(`${labelFor(d.txn_type)} recorded: ${fmtQty(d.quantity)} ${item?.unit ?? ""} of ${item?.name ?? "item"}.`);
  }
  return (
    <Modal title="Record movement" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Record</Btn></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {a.error ? <div className="sm:col-span-2"><Banner tone="error">{a.error}</Banner></div> : null}
        <SelectField label="Type" value={d.txn_type} onChange={set("txn_type")} options={TYPES} required />
        <SelectField label="Item" value={d.item_id} onChange={set("item_id")} options={itemOptions(items.data?.items)} placeholder="Choose an item" error={err.item_id} required hint={item ? `${fmtQty(item.current_qty)} ${item.unit} on hand` : undefined} />
        <TextField label="Quantity" value={d.quantity} onChange={set("quantity")} inputMode="decimal" error={err.quantity} required />
        <SelectField label="Location" value={d.location_id} onChange={set("location_id")} options={locationOptions(locs.data?.items)} placeholder="Default location" />
        {d.txn_type === "issue" ? <TextField label="Department" value={d.department_name} onChange={set("department_name")} error={err.department_name} required maxLength={120} /> : null}
        <TextField label="Reference" value={d.reference_no} onChange={set("reference_no")} maxLength={80} hint="Challan, requisition or slip number." />
        <div className="sm:col-span-2"><TextAreaField label="Notes" value={d.notes} onChange={set("notes")} maxLength={500} rows={2} /></div>
      </div>
    </Modal>
  );
}

function TransferForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const items = useItems(); const locs = useLocations();
  const [d, setD] = useState({ item_id: "", from_location_id: "", to_location_id: "", quantity: "", reference_no: "", notes: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const set = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  const levels = useResource((signal) => (d.item_id ? api.inventory.stockLevels(d.item_id, { signal }) : Promise.resolve({ items: [] })), [d.item_id]);
  const held = (levels.data?.items ?? []).find((l) => l.location_id === d.from_location_id)?.qty;
  async function submit() {
    const x: Record<string, string> = {};
    if (!d.item_id) x.item_id = "Choose an item.";
    if (!d.from_location_id) x.from_location_id = "Choose where it is now.";
    if (!d.to_location_id) x.to_location_id = "Choose where it is going.";
    if (d.from_location_id && d.from_location_id === d.to_location_id) x.to_location_id = "Choose a different location.";
    if (!(Number(d.quantity) > 0)) x.quantity = "Enter a quantity above zero.";
    else if (held !== undefined && Number(d.quantity) > held) x.quantity = `Only ${fmtQty(held)} is held there.`;
    setErr(x); if (Object.keys(x).length) return;
    const res = await a.run(() => api.inventory.transfer({ item_id: d.item_id, from_location_id: d.from_location_id, to_location_id: d.to_location_id, quantity: Number(d.quantity), ...(d.reference_no.trim() ? { reference_no: d.reference_no.trim() } : {}), ...(d.notes.trim() ? { notes: d.notes.trim() } : {}) }));
    if (res) onDone("Transfer recorded. The item's total is unchanged.");
  }
  const lo = locationOptions(locs.data?.items);
  return (
    <Modal title="Transfer stock" onClose={onClose} description="Moves stock from one location to another." footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Transfer</Btn></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {a.error ? <div className="sm:col-span-2"><Banner tone="error">{a.error}</Banner></div> : null}
        <div className="sm:col-span-2"><SelectField label="Item" value={d.item_id} onChange={set("item_id")} options={itemOptions(items.data?.items)} placeholder="Choose an item" error={err.item_id} required /></div>
        <SelectField label="From" value={d.from_location_id} onChange={set("from_location_id")} options={lo} placeholder="Choose" error={err.from_location_id} required hint={held !== undefined ? `${fmtQty(held)} held here` : undefined} />
        <SelectField label="To" value={d.to_location_id} onChange={set("to_location_id")} options={lo} placeholder="Choose" error={err.to_location_id} required />
        <TextField label="Quantity" value={d.quantity} onChange={set("quantity")} inputMode="decimal" error={err.quantity} required />
        <TextField label="Reference" value={d.reference_no} onChange={set("reference_no")} maxLength={80} />
        <div className="sm:col-span-2"><TextAreaField label="Notes" value={d.notes} onChange={set("notes")} maxLength={500} rows={2} /></div>
      </div>
    </Modal>
  );
}
