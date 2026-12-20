"use client";

import { useState } from "react";
import { Download, Plus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { formatInrFromPaise } from "@/lib/portal/format";
import { parseRupeesToPaise } from "@/lib/admin/format";
import { fmtQty, isLowStock, labelFor } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, ScreenHeader, SearchBox, SelectField, Status, TextField, useAction, useNotice, useResource, useTable } from "../kit";
import type { Caps, Item } from "../types";

const CATEGORIES = ["stationery", "lab_consumable", "sports", "cleaning", "medical", "uniform", "books", "maintenance", "other"] as const;
const UNITS = ["pcs", "box", "ream", "kg", "liter", "pack", "set"] as const;
const catOptions = CATEGORIES.map((c) => ({ value: c, label: labelFor(c) }));
const unitOptions = UNITS.map((u) => ({ value: u, label: u }));
const FIELDS = ["item_code", "name", "category", "storage_location"] as const;

interface Draft { item_code: string; name: string; category: string; unit: string; current_qty: string; reorder_level: string; cost: string; storage_location: string; is_active: boolean }
const blank: Draft = { item_code: "", name: "", category: "stationery", unit: "pcs", current_qty: "0", reorder_level: "0", cost: "", storage_location: "", is_active: true };

export function ItemsScreen({ caps }: { caps: Caps }) {
  const r = useResource((signal) => api.inventory.items({}, { signal }), []);
  const [cat, setCat] = useState(""); const [state, setState] = useState("active");
  const rows = r.data?.items ?? [];
  const t = useTable(rows as unknown as Record<string, unknown>[], FIELDS, 10, (x) => (!cat || x.category === cat) && (state === "all" || (state === "active") === (x.is_active as boolean)));
  const [editing, setEditing] = useState<Item | "new" | null>(null);
  const notice = useNotice();
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  return (
    <>
      <ScreenHeader title="Items" description="Opening quantity can be set only when an item is created. After that, stock changes only through receipts, issues, transfers and approved adjustments."
        actions={<>
          <a className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-medium text-[#14283F] hover:border-[#167C80] hover:text-[#167C80]" href={api.inventory.csvUrl} download><Download className="h-4 w-4" aria-hidden="true" />Export CSV</a>
          {caps.invWrite ? <Btn onClick={() => setEditing("new")}><Plus className="h-4 w-4" aria-hidden="true" />Add item</Btn> : null}
        </>} />
      {notice.node}
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="flex flex-wrap items-end gap-3">
        <SearchBox value={t.query} onChange={t.setQuery} placeholder="Search code, name, location" />
        <div className="w-44"><SelectField label="Category" value={cat} onChange={(v) => { setCat(v); t.resetPage(); }} options={catOptions} placeholder="All categories" /></div>
        <div className="w-36"><SelectField label="Status" value={state} onChange={(v) => { setState(v); t.resetPage(); }} options={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "all", label: "All" }]} /></div>
      </div>
      <DataTable caption="Inventory items" loading={r.loading} rows={t.view.rows as unknown as Item[]} rowKey={(i) => i.id} onRowClick={caps.invWrite ? (i) => setEditing(i) : undefined}
        empty={<EmptyNote>{rows.length === 0 ? "No items yet. Add the first item to start tracking stock." : "No item matches these filters."}</EmptyNote>}
        columns={[{ key: "c", header: "Code", render: (i) => i.item_code }, { key: "n", header: "Name", render: (i) => <span>{i.name}<span className="block text-xs text-[#64748B]">{labelFor(i.category)}</span></span> },
          { key: "q", header: "On hand", align: "right", render: (i) => <span className={isLowStock(i) ? "font-semibold text-[#b45309]" : ""}>{fmtQty(i.current_qty)} {i.unit}</span> }, { key: "r", header: "Reorder at", align: "right", hideOnMobile: true, render: (i) => fmtQty(i.reorder_level) },
          { key: "u", header: "Unit cost", align: "right", render: (i) => formatInrFromPaise(i.unit_cost_paise) }, { key: "l", header: "Location", hideOnMobile: true, render: (i) => i.storage_location ?? "—" },
          { key: "s", header: "Status", render: (i) => isLowStock(i) ? <Status value="pending" label="Low stock" /> : <Status value={i.is_active ? "active" : "closed"} label={i.is_active ? "Active" : "Inactive"} /> }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {editing ? <ItemForm item={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function ItemForm({ item, onClose, onSaved }: { item: Item | null; onClose: () => void; onSaved: (m: string) => void }) {
  const [d, setD] = useState<Draft>(item ? { item_code: item.item_code, name: item.name, category: item.category, unit: item.unit, current_qty: String(item.current_qty), reorder_level: String(item.reorder_level), cost: item.unit_cost_paise ? String(item.unit_cost_paise / 100) : "", storage_location: item.storage_location ?? "", is_active: item.is_active } : blank);
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((s) => ({ ...s, [k]: v }));
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const x: Record<string, string> = {};
    const paise = d.cost.trim() === "" ? 0 : parseRupeesToPaise(d.cost);
    if (!item && !d.item_code.trim()) x.item_code = "Enter a code.";
    if (!d.name.trim()) x.name = "Enter a name.";
    if (paise === null) x.cost = "Enter an amount like 125 or 125.50.";
    if (!(Number(d.reorder_level) >= 0)) x.reorder_level = "Enter zero or more.";
    if (!item && !(Number(d.current_qty) >= 0)) x.current_qty = "Enter zero or more.";
    setErr(x); if (Object.keys(x).length) return;
    const body = item
      ? { name: d.name.trim(), category: d.category, unit: d.unit, reorder_level: Number(d.reorder_level), unit_cost_paise: paise ?? 0, storage_location: d.storage_location.trim() || null, is_active: d.is_active }
      : { item_code: d.item_code.trim(), name: d.name.trim(), category: d.category, unit: d.unit, current_qty: Number(d.current_qty), reorder_level: Number(d.reorder_level), unit_cost_paise: paise ?? 0, storage_location: d.storage_location.trim() || null, is_active: true };
    const ok = await a.run(() => (item ? api.inventory.updateItem(item.id, body) : api.inventory.createItem(body)));
    if (ok) onSaved(item ? `${d.name.trim()} updated.` : `${d.name.trim()} added.`);
  }
  return (
    <Modal title={item ? `Edit ${item.item_code}` : "Add item"} onClose={onClose} description={item ? "The quantity on hand cannot be edited here." : "Quantity entered now is the opening balance."}
      footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={(e) => void submit(e as unknown as React.FormEvent)}>{item ? "Save changes" : "Add item"}</Btn></>}>
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
        {a.error ? <div className="sm:col-span-2"><Banner tone="error">{a.error}</Banner></div> : null}
        <TextField label="Item code" value={d.item_code} onChange={(v) => set("item_code", v)} error={err.item_code} required disabled={!!item} maxLength={60} hint={item ? "A code cannot change." : "Unique in your school, e.g. STN-A4-REAM."} />
        <TextField label="Name" value={d.name} onChange={(v) => set("name", v)} error={err.name} required maxLength={200} />
        <SelectField label="Category" value={d.category} onChange={(v) => set("category", v)} options={catOptions} required />
        <SelectField label="Unit" value={d.unit} onChange={(v) => set("unit", v)} options={unitOptions} required />
        {!item ? <TextField label="Opening quantity" value={d.current_qty} onChange={(v) => set("current_qty", v)} error={err.current_qty} inputMode="decimal" /> : null}
        <TextField label="Reorder level" value={d.reorder_level} onChange={(v) => set("reorder_level", v)} error={err.reorder_level} inputMode="decimal" hint="Low-stock warning at or below this." />
        <TextField label="Unit cost (₹)" value={d.cost} onChange={(v) => set("cost", v)} error={err.cost} inputMode="decimal" />
        <TextField label="Usual shelf or room" value={d.storage_location} onChange={(v) => set("storage_location", v)} maxLength={160} />
        {item ? <label className="flex items-center gap-2 text-sm text-[#14283F] sm:col-span-2"><input type="checkbox" checked={d.is_active} onChange={(e) => set("is_active", e.target.checked)} className="h-4 w-4 rounded border-slate-300 accent-[#167C80]" />Item is in use (untick to retire it without losing its history)</label> : null}
      </form>
    </Modal>
  );
}
