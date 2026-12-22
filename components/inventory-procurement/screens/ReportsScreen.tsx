"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { fmtQty, labelFor, toCsv } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Btn, DataTable, EmptyNote, Pager, Panel, SearchBox, SelectField, TextField, useResource, useTable, when } from "../kit";
import { itemOptions, useItems } from "../lookups";
import type { AuditEntry, Caps, Movement } from "../types";

const TYPES = ["stock_in", "issue", "return_to_store", "adjustment_in", "adjustment_out", "damaged_writeoff"].map((v) => ({ value: v, label: labelFor(v) }));
const SCOPES = [{ value: "all", label: "Everything" }, { value: "inventory", label: "Inventory" }, { value: "procurement", label: "Procurement" }, { value: "assets", label: "Assets" }];
const PAGE = 25;

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}

export function ReportsScreen({ caps }: { caps: Caps }) {
  return <><MovementHistory /><AuditTrail caps={caps} /></>;
}

function MovementHistory() {
  const items = useItems();
  const [itemId, setItemId] = useState(""); const [type, setType] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const mv = useResource((signal) => api.inventory.movements({ item_id: itemId || undefined, txn_type: type || undefined }, { signal }), [itemId, type]);
  const name = new Map((items.data?.items ?? []).map((i) => [i.id, `${i.item_code} · ${i.name}`]));
  const inRange = (m: Movement) => (!from || m.created_at.slice(0, 10) >= from) && (!to || m.created_at.slice(0, 10) <= to);
  const t = useTable((mv.data?.items ?? []) as unknown as Record<string, unknown>[], ["reference_no", "department_name", "notes"], 10, (r) => inRange(r as unknown as Movement));
  const exportRows = (mv.data?.items ?? []).filter(inRange);
  return (
    <Panel title="Movement history" description="The latest 200 movements for the selection, newest first. Narrow by item, type or date; export what you see."
      action={<Btn small variant="secondary" disabled={exportRows.length === 0} onClick={() => download("stock-movements.csv", toCsv(["When", "Item", "Type", "Quantity", "Before", "After", "Department", "Reference", "Notes"], exportRows.map((m) => [m.created_at, name.get(m.item_id) ?? m.item_id, m.txn_type, m.quantity, m.qty_before, m.qty_after, m.department_name, m.reference_no, m.notes])))}><Download className="h-3.5 w-3.5" aria-hidden="true" />Export CSV</Btn>}>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <SearchBox value={t.query} onChange={t.setQuery} placeholder="Search reference, department, notes" />
        <div className="w-56"><SelectField label="Item" value={itemId} onChange={(v) => { setItemId(v); t.resetPage(); }} options={itemOptions(items.data?.items, false)} placeholder="All items" /></div>
        <div className="w-44"><SelectField label="Type" value={type} onChange={(v) => { setType(v); t.resetPage(); }} options={TYPES} placeholder="All types" /></div>
        <div className="w-40"><TextField label="From" type="date" value={from} onChange={(v) => { setFrom(v); t.resetPage(); }} /></div>
        <div className="w-40"><TextField label="To" type="date" value={to} onChange={(v) => { setTo(v); t.resetPage(); }} /></div>
      </div>
      {mv.error ? <PortalErrorState compact message={mv.error} onRetry={mv.reload} retrying={mv.loading} /> : null}
      <DataTable caption="Movement history" loading={mv.loading} rows={t.view.rows as unknown as Movement[]} rowKey={(m) => m.id} empty={<EmptyNote>No movements match.</EmptyNote>}
        columns={[{ key: "w", header: "When", render: (m) => when(m.created_at) }, { key: "i", header: "Item", render: (m) => name.get(m.item_id) ?? "—" }, { key: "t", header: "Type", render: (m) => labelFor(m.txn_type) }, { key: "q", header: "Qty", align: "right", render: (m) => fmtQty(m.quantity) },
          { key: "b", header: "Balance", align: "right", hideOnMobile: true, render: (m) => `${fmtQty(m.qty_before)} → ${fmtQty(m.qty_after)}` }, { key: "d", header: "Department", hideOnMobile: true, render: (m) => m.department_name ?? "—" }, { key: "r", header: "Reference", render: (m) => m.reference_no ?? "—" },
          { key: "a", header: "Approved by", hideOnMobile: true, render: (m) => m.approved_by ? m.approved_by.slice(0, 8) : "—" }]} />
      <Pager p={t.view} onPage={t.setPage} />
    </Panel>
  );
}

const ACTION_WORDS: Record<string, string> = { "inventory.adjustment.requested": "Adjustment requested", "inventory.adjustment.approved": "Adjustment approved", "inventory.adjustment.rejected": "Adjustment rejected", "inventory.transfer.recorded": "Stock transferred", "procurement.grn_recorded": "Goods receipt recorded", "assets.capitalized_from_grn": "Assets registered from a receipt" };
const actionLabel = (a: string) => ACTION_WORDS[a] ?? labelFor(a.replace(/\./g, " ").replace(/_/g, " ")).replace(/\s+/g, " ");

function AuditTrail({ caps }: { caps: Caps }) {
  const [scope, setScope] = useState("all"); const [resource, setResource] = useState(""); const [page, setPage] = useState(1);
  const r = useResource((signal) => api.inventory.auditTrail({ scope, resource_id: resource.trim() || undefined, limit: PAGE, offset: (page - 1) * PAGE }, { signal }), [scope, resource, page]);
  if (!caps.office) return <Panel title="Audit trail"><EmptyNote>The audit trail is limited to the principal, administrators and the accountant.</EmptyNote></Panel>;
  const total = r.data?.total ?? 0, pages = Math.max(1, Math.ceil(total / PAGE));
  const view = { rows: [], page, pages, total, from: total === 0 ? 0 : (page - 1) * PAGE + 1, to: Math.min(total, page * PAGE) };
  return (
    <Panel title="Audit trail" description="Who did what, and when. Entries cannot be edited or deleted from here.">
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <div className="w-48"><SelectField label="Area" value={scope} onChange={(v) => { setScope(v); setPage(1); }} options={SCOPES} /></div>
        <div className="w-72"><TextField label="Follow one record (its id)" value={resource} onChange={(v) => { setResource(v); setPage(1); }} placeholder="Paste a record id" /></div>
      </div>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <DataTable caption="Audit trail" loading={r.loading} rows={r.data?.items ?? []} rowKey={(e: AuditEntry) => e.id} empty={<EmptyNote>No audit entries for this selection.</EmptyNote>}
        columns={[{ key: "w", header: "When", render: (e) => when(e.created_at) }, { key: "a", header: "Action", render: (e) => actionLabel(e.action) }, { key: "r", header: "Role", render: (e) => e.actor_role ? labelFor(e.actor_role) : "System" },
          { key: "u", header: "Person", hideOnMobile: true, render: (e) => e.actor_user_id ? e.actor_user_id.slice(0, 8) : "—" }, { key: "t", header: "Record", hideOnMobile: true, render: (e) => `${labelFor(e.resource_type)}${e.resource_id ? ` ${e.resource_id.slice(0, 8)}` : ""}` },
          { key: "m", header: "Detail", hideOnMobile: true, render: (e) => <span className="text-xs text-[#64748B]">{Object.entries(e.metadata ?? {}).slice(0, 4).map(([k, v]) => `${k.replace(/_/g, " ")}: ${typeof v === "object" ? "…" : String(v)}`).join(" · ") || "—"}</span> }]} />
      <Pager p={view} onPage={setPage} />
    </Panel>
  );
}
