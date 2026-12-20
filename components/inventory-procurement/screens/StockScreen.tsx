"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { fmtQty } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { CampusField, useCampusChoice } from "../CampusField";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, Panel, ScreenHeader, SearchBox, SelectField, Status, TextField, useAction, useNotice, useResource, useTable } from "../kit";
import { itemOptions, useItems, useLocations } from "../lookups";
import type { Caps, Location, StockLevel } from "../types";

export function StockScreen({ caps }: { caps: Caps }) {
  const locs = useLocations(); const items = useItems();
  const [itemId, setItemId] = useState(""); const [locId, setLocId] = useState("");
  const levels = useResource((signal) => api.inventory.stockLevels(itemId || undefined, { signal }), [itemId]);
  const [editing, setEditing] = useState<Location | "new" | null>(null);
  const notice = useNotice();
  const rows = (levels.data?.items ?? []).filter((l) => !locId || l.location_id === locId);
  const t = useTable(rows as unknown as Record<string, unknown>[], ["item_code", "item_name", "location_code"], 10);
  const nameOf = new Map((locs.data?.items ?? []).map((l) => [l.id, l.name]));
  if (locs.error && !locs.data) return <PortalErrorState compact message={locs.error} onRetry={locs.reload} retrying={locs.loading} />;
  return (
    <>
      {notice.node}
      <Panel title="Locations" description="Stores, labs, the sports room: anywhere stock is held. One location is the default; receipts without a chosen location go there."
        action={caps.invWrite ? <Btn small onClick={() => setEditing("new")}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add location</Btn> : undefined}>
        <DataTable caption="Stock locations" loading={locs.loading} rows={locs.data?.items ?? []} rowKey={(l) => l.id} onRowClick={caps.invWrite ? (l) => setEditing(l) : undefined}
          empty={<EmptyNote>No location yet. One is created automatically the first time stock moves.</EmptyNote>}
          columns={[{ key: "c", header: "Code", render: (l) => l.code }, { key: "n", header: "Name", render: (l) => l.name }, { key: "d", header: "Default", render: (l) => l.is_default ? <Status value="active" label="Default" /> : "—" }, { key: "s", header: "Status", render: (l) => <Status value={l.is_active ? "active" : "closed"} label={l.is_active ? "In use" : "Retired"} /> }]} />
      </Panel>

      <ScreenHeader title="Stock by location" description="How much of each item each location holds. The totals always add up to the item's quantity on hand." />
      <div className="flex flex-wrap items-end gap-3">
        <SearchBox value={t.query} onChange={t.setQuery} placeholder="Search item or location" />
        <div className="w-60"><SelectField label="Item" value={itemId} onChange={(v) => { setItemId(v); t.resetPage(); }} options={itemOptions(items.data?.items, false)} placeholder="All items" /></div>
        <div className="w-52"><SelectField label="Location" value={locId} onChange={(v) => { setLocId(v); t.resetPage(); }} options={(locs.data?.items ?? []).map((l) => ({ value: l.id, label: `${l.code} · ${l.name}` }))} placeholder="All locations" /></div>
      </div>
      {levels.error ? <PortalErrorState compact message={levels.error} onRetry={levels.reload} retrying={levels.loading} /> : null}
      <DataTable caption="Stock levels" loading={levels.loading} rows={t.view.rows as unknown as StockLevel[]} rowKey={(l) => `${l.item_id}:${l.location_id}`}
        empty={<EmptyNote>{rows.length === 0 ? "No stock is held yet. Record a receipt to put stock into a location." : "Nothing matches your search."}</EmptyNote>}
        columns={[{ key: "i", header: "Item", render: (l) => <span>{l.item_name}<span className="block text-xs text-[#64748B]">{l.item_code}</span></span> }, { key: "l", header: "Location", render: (l) => `${l.location_code}${nameOf.get(l.location_id) ? ` · ${nameOf.get(l.location_id)}` : ""}` }, { key: "q", header: "Quantity", align: "right", render: (l) => fmtQty(l.qty) }]} />
      <Pager p={t.view} onPage={t.setPage} />
      {editing ? <LocationForm loc={editing === "new" ? null : editing} onClose={() => setEditing(null)} onSaved={(m) => { setEditing(null); notice.say(m); locs.reload(); levels.reload(); }} /> : null}
    </>
  );
}

function LocationForm({ loc, onClose, onSaved }: { loc: Location | null; onClose: () => void; onSaved: (m: string) => void }) {
  const campus = useCampusChoice();
  const [code, setCode] = useState(loc?.code ?? ""); const [name, setName] = useState(loc?.name ?? "");
  const [isDefault, setDefault] = useState(loc?.is_default ?? false); const [active, setActive] = useState(loc?.is_active ?? true);
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  async function submit() {
    const x: Record<string, string> = {};
    if (!loc && !/^[A-Za-z0-9._-]{1,30}$/.test(code.trim())) x.code = "Use letters, digits . _ - (up to 30).";
    if (!name.trim()) x.name = "Enter a name.";
    if (!loc && campus.missing) x.campus = "Choose the campus this location belongs to.";
    setErr(x); if (Object.keys(x).length) return;
    const ok = await a.run(() => api.inventory.saveLocation(loc ? { id: loc.id, name: name.trim(), is_default: isDefault, is_active: active } : { ...campus.payload, code: code.trim(), name: name.trim(), is_default: isDefault }));
    if (ok) onSaved(`${name.trim()} saved.`);
  }
  return (
    <Modal title={loc ? `Edit ${loc.code}` : "Add location"} size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Save</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <TextField label="Code" value={code} onChange={setCode} error={err.code} required disabled={!!loc} maxLength={30} hint="Short and unique, e.g. STORE-1." />
        <TextField label="Name" value={name} onChange={setName} error={err.name} required maxLength={120} />
        {loc ? null : <CampusField choice={campus} error={err.campus} />}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isDefault} onChange={(e) => setDefault(e.target.checked)} className="h-4 w-4 accent-[#167C80]" />Make this the default location</label>
        {loc ? <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-[#167C80]" />In use (untick to retire it; it must hold no stock)</label> : null}
      </div>
    </Modal>
  );
}
