"use client";

import Link from "next/link";
import { AlertTriangle, ArrowLeftRight, Boxes, ClipboardCheck, IndianRupee, ShieldCheck } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { StatCard } from "@/components/portal/StatCard";
import { formatInrCompactFromPaise, formatInrFromPaise } from "@/lib/portal/format";
import { fmtQty, labelFor, stockValuePaise } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { DataTable, EmptyNote, Panel, Status, useResource, when } from "../kit";
import { hrefFor } from "../nav";
import type { Caps } from "../types";

export function InventoryDashboard({ caps }: { caps: Caps }) {
  const r = useResource(async (signal) => {
    const o = { signal };
    const [items, low, adj, aud, rec, mov] = await Promise.all([api.inventory.items({}, o), api.inventory.lowStock(o), api.inventory.adjustments("pending", o), api.inventory.audits("pending_approval", o), api.inventory.reconcile(undefined, o), api.inventory.movements({}, o)]);
    return { items: items.items, low: low.items, adj: adj.items, aud: aud.items, rec, mov: mov.items.slice(0, 8) };
  }, []);
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const d = r.data, byId = new Map((d?.items ?? []).map((i) => [i.id, i]));
  const active = (d?.items ?? []).filter((i) => i.is_active);
  const waiting = (d?.adj.length ?? 0) + (d?.aud.length ?? 0);
  const mismatches = (d?.rec.item_mismatches.length ?? 0) + (d?.rec.location_mismatches.length ?? 0);
  return (
    <>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active items" value={d ? String(active.length) : null} loading={!d} icon={<Boxes className="h-4 w-4" />} subtitle={d ? `${d.items.length - active.length} inactive` : undefined} />
        <StatCard label="Stock value" value={d ? formatInrCompactFromPaise(stockValuePaise(active)) : null} valueTitle={d ? formatInrFromPaise(stockValuePaise(active)) : undefined} loading={!d} icon={<IndianRupee className="h-4 w-4" />} accent="navy" subtitle="Quantity × unit cost, active items" />
        <StatCard label="Low stock" value={d ? String(d.low.length) : null} loading={!d} icon={<AlertTriangle className="h-4 w-4" />} accent={d && d.low.length > 0 ? "amber" : "green"} subtitle={d && d.low.length > 0 ? "At or below the reorder level" : "Everything is above its reorder level"} />
        <StatCard label="Waiting for approval" value={d ? String(waiting) : null} loading={!d} icon={<ClipboardCheck className="h-4 w-4" />} accent={waiting > 0 ? "amber" : "green"} subtitle={d ? `${d.adj.length} adjustment${d.adj.length === 1 ? "" : "s"}, ${d.aud.length} count${d.aud.length === 1 ? "" : "s"}` : undefined} />
      </div>

      {d ? (
        <div role="status" className={`flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-sm ${mismatches === 0 ? "border-emerald-200 bg-emerald-50 text-[#15803D]" : "border-red-200 bg-red-50 text-[#b91c1c]"}`}>
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          {mismatches === 0 ? "Reconciled: every item's total equals the sum of its locations, and every location equals its opening balance plus movements and transfers." : `${mismatches} difference${mismatches === 1 ? "" : "s"} found between item totals, locations and movements.`}
          <Link className="ml-auto font-medium underline underline-offset-2" href={hrefFor("inventory", "audits")}>Open reconciliation</Link>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Low stock" description="Items at or below their reorder level" action={caps.invWrite ? <Link className="text-xs font-medium text-[#167C80] hover:underline" href={hrefFor("procurement", "indents")}>Raise an indent</Link> : undefined}>
          <DataTable caption="Low stock items" loading={r.loading} rows={d?.low.slice(0, 8) ?? []} rowKey={(i) => i.id} empty={<EmptyNote>No item is below its reorder level.</EmptyNote>}
            columns={[{ key: "n", header: "Item", render: (i) => <span><span className="font-medium text-[#14283F]">{i.name}</span><span className="block text-xs text-[#64748B]">{i.item_code}</span></span> },
              { key: "q", header: "On hand", align: "right", render: (i) => `${fmtQty(i.current_qty)} ${i.unit}` }, { key: "r", header: "Reorder at", align: "right", hideOnMobile: true, render: (i) => fmtQty(i.reorder_level) },
              { key: "s", header: "Severity", render: (i) => <Status value={i.severity === "critical" ? "rejected" : "pending"} label={labelFor(i.severity)} /> }]} />
        </Panel>

        <Panel title="Waiting for approval" description="A different principal decides each of these" action={<Link className="text-xs font-medium text-[#167C80] hover:underline" href={hrefFor("inventory", "adjustments")}>Review</Link>}>
          {d && d.adj.length + d.aud.length === 0 ? <EmptyNote>Nothing is waiting.</EmptyNote> : (
            <ul className="divide-y divide-[#EEF2F6] text-sm">
              {d?.adj.slice(0, 5).map((a) => <li key={a.id} className="flex items-center justify-between gap-3 py-2"><span><span className="font-medium text-[#14283F]">{labelFor(a.txn_type)}</span> · {fmtQty(a.quantity)} × {byId.get(a.item_id)?.name ?? "item"}<span className="block text-xs text-[#64748B]">{a.reason}</span></span><Status value="pending" /></li>)}
              {d?.aud.slice(0, 5).map((a) => <li key={a.id} className="flex items-center justify-between gap-3 py-2"><span><span className="font-medium text-[#14283F]">Stock count</span> · {byId.get(a.item_id)?.name ?? "item"}<span className="block text-xs text-[#64748B]">Counted {fmtQty(a.physical_qty)}, system {fmtQty(a.system_qty)}</span></span><Status value="pending_approval" /></li>)}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title="Recent movements" action={<Link className="inline-flex items-center gap-1 text-xs font-medium text-[#167C80] hover:underline" href={hrefFor("inventory", "movements")}><ArrowLeftRight className="h-3.5 w-3.5" />All movements</Link>}>
        <DataTable caption="Recent stock movements" loading={r.loading} rows={d?.mov ?? []} rowKey={(m) => m.id} empty={<EmptyNote>No stock has moved yet. Record a receipt or an issue to begin.</EmptyNote>}
          columns={[{ key: "w", header: "When", render: (m) => when(m.created_at) }, { key: "i", header: "Item", render: (m) => byId.get(m.item_id)?.name ?? "—" }, { key: "t", header: "Type", render: (m) => labelFor(m.txn_type) },
            { key: "q", header: "Qty", align: "right", render: (m) => fmtQty(m.quantity) }, { key: "a", header: "Balance", align: "right", hideOnMobile: true, render: (m) => `${fmtQty(m.qty_before)} → ${fmtQty(m.qty_after)}` }, { key: "r", header: "Reference", hideOnMobile: true, render: (m) => m.reference_no ?? "—" }]} />
      </Panel>
    </>
  );
}
