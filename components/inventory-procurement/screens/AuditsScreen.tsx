"use client";

import { useState } from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { fmtQty, isOwnRequest } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, Panel, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, useTable, when } from "../kit";
import { itemOptions, useItems } from "../lookups";
import type { Caps, Reconciliation, StockAudit } from "../types";

const STATUS = [{ value: "pending_approval", label: "Waiting for approval" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }];

export function AuditsScreen({ caps }: { caps: Caps }) {
  const items = useItems();
  const [status, setStatus] = useState("");
  const audits = useResource((signal) => api.inventory.audits(status || undefined, { signal }), [status]);
  const [counting, setCounting] = useState(false);
  const [deciding, setDeciding] = useState<{ a: StockAudit; decision: "approve" | "reject" } | null>(null);
  const notice = useNotice();
  const name = new Map((items.data?.items ?? []).map((i) => [i.id, `${i.item_code} · ${i.name}`]));
  const t = useTable((audits.data?.items ?? []) as unknown as Record<string, unknown>[], ["reason"], 8);
  return (
    <>
      {notice.node}
      <Reconcile />
      <Panel title="Stock counts" description="Count what is physically on the shelf. A difference from the system quantity is applied only after a different principal approves it."
        action={caps.invWrite ? <Btn small onClick={() => setCounting(true)}><ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />Record a count</Btn> : undefined}>
        <div className="mb-3 w-56"><SelectField label="Show" value={status} onChange={(v) => { setStatus(v); t.resetPage(); }} options={STATUS} placeholder="All counts" /></div>
        {audits.error ? <PortalErrorState compact message={audits.error} onRetry={audits.reload} retrying={audits.loading} /> : null}
        <DataTable caption="Stock counts" loading={audits.loading} rows={t.view.rows as unknown as StockAudit[]} rowKey={(a) => a.id} empty={<EmptyNote>No counts recorded for this selection.</EmptyNote>}
          columns={[{ key: "w", header: "Counted", render: (a) => when(a.created_at) }, { key: "i", header: "Item", render: (a) => name.get(a.item_id) ?? "—" },
            { key: "s", header: "System", align: "right", render: (a) => fmtQty(a.system_qty) }, { key: "p", header: "Physical", align: "right", render: (a) => fmtQty(a.physical_qty) },
            { key: "v", header: "Difference", align: "right", render: (a) => <span className={a.variance_qty === 0 ? "" : "font-semibold text-[#b45309]"}>{a.variance_qty > 0 ? "+" : ""}{fmtQty(a.variance_qty)}</span> },
            { key: "t", header: "Status", render: (a) => <Status value={a.status} /> },
            { key: "a", header: "", hideOnMobile: false, render: (a) => a.status !== "pending_approval" || !caps.invApprove ? null : isOwnRequest(a.counted_by, caps.userId)
              ? <span className="text-xs text-[#64748B]">You counted this; a different principal decides</span>
              : <span className="flex justify-end gap-1.5"><Btn small onClick={() => setDeciding({ a, decision: "approve" })}>Approve</Btn><Btn small variant="secondary" onClick={() => setDeciding({ a, decision: "reject" })}>Reject</Btn></span> }]} />
        <Pager p={t.view} onPage={t.setPage} />
      </Panel>
      {counting ? <CountForm onClose={() => setCounting(false)} onDone={(m) => { setCounting(false); notice.say(m); audits.reload(); }} /> : null}
      {deciding ? <DecideForm audit={deciding.a} decision={deciding.decision} itemName={name.get(deciding.a.item_id) ?? "item"} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); notice.say(m); audits.reload(); items.reload(); }} /> : null}
    </>
  );
}

function Reconcile() {
  const r = useResource((signal) => api.inventory.reconcile(undefined, { signal }), []);
  const d: Reconciliation | null = r.data;
  const diffs = (d?.item_mismatches.length ?? 0) + (d?.location_mismatches.length ?? 0);
  return (
    <Panel title="Reconciliation" description="Checks that each item's total equals the sum of its locations, and each location equals its opening balance plus every movement and transfer."
      action={<Btn small variant="secondary" busy={r.loading} onClick={r.reload}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Run again</Btn>}>
      {r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : !d ? <p className="text-sm text-[#64748B]">Checking…</p> : diffs === 0 ? <Banner tone="success">Everything reconciles. No differences found.</Banner> : (
        <div className="space-y-3">
          <Banner tone="error">{diffs} difference{diffs === 1 ? "" : "s"} found. Do not adjust stock to hide them: raise an adjustment with the reason, and keep the movement history.</Banner>
          {d.item_mismatches.length ? <DataTable caption="Items whose total differs from their locations" rows={d.item_mismatches} rowKey={(m) => m.item_id} empty={null}
            columns={[{ key: "c", header: "Item", render: (m) => m.item_code }, { key: "t", header: "Item total", align: "right", render: (m) => fmtQty(m.item_total) }, { key: "s", header: "Sum of locations", align: "right", render: (m) => fmtQty(m.sum_of_locations) }]} /> : null}
          {d.location_mismatches.length ? <DataTable caption="Locations whose quantity differs from movements" rows={d.location_mismatches} rowKey={(m) => `${m.item_id}:${m.location_id}`} empty={null}
            columns={[{ key: "i", header: "Item", render: (m) => m.item_id.slice(0, 8) }, { key: "l", header: "Location", render: (m) => m.location_id.slice(0, 8) }, { key: "r", header: "Recorded", align: "right", render: (m) => fmtQty(m.recorded_qty) }, { key: "e", header: "Expected", align: "right", render: (m) => fmtQty(m.expected_qty) }]} /> : null}
        </div>
      )}
    </Panel>
  );
}

function CountForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const items = useItems();
  const [itemId, setItemId] = useState(""); const [qty, setQty] = useState(""); const [reason, setReason] = useState("");
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const item = items.data?.items.find((i) => i.id === itemId);
  const diff = item && qty.trim() !== "" && Number(qty) >= 0 ? Number(qty) - item.current_qty : null;
  async function submit() {
    const x: Record<string, string> = {};
    if (!itemId) x.item = "Choose an item.";
    if (qty.trim() === "" || !(Number(qty) >= 0)) x.qty = "Enter the quantity you counted (zero is allowed).";
    setErr(x); if (Object.keys(x).length) return;
    const res = await a.run(() => api.inventory.createAudit({ item_id: itemId, physical_qty: Number(qty), reason: reason.trim() || null }));
    if (res) onDone(diff === 0 ? "Count recorded. It matches the system." : "Count recorded. A different principal must approve the difference before stock changes.");
  }
  return (
    <Modal title="Record a stock count" size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Record count</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <SelectField label="Item" value={itemId} onChange={setItemId} options={itemOptions(items.data?.items)} placeholder="Choose an item" error={err.item} required />
        <TextField label="Quantity counted" value={qty} onChange={setQty} inputMode="decimal" error={err.qty} required hint={item ? `System says ${fmtQty(item.current_qty)} ${item.unit}.` : undefined} />
        {diff !== null && diff !== 0 ? <Banner tone="warning">Difference of {diff > 0 ? "+" : ""}{fmtQty(diff)} {item?.unit}. It will not change stock until approved.</Banner> : null}
        <TextAreaField label="Reason for the difference" value={reason} onChange={setReason} rows={2} maxLength={500} />
      </div>
    </Modal>
  );
}

function DecideForm({ audit, decision, itemName, onClose, onDone }: { audit: StockAudit; decision: "approve" | "reject"; itemName: string; onClose: () => void; onDone: (m: string) => void }) {
  const [reason, setReason] = useState("");
  const a = useAction();
  async function submit() {
    const res = await a.run(() => api.inventory.decideAudit(audit.id, { decision, reason: reason.trim() || null }));
    if (res) onDone(decision === "approve" ? "Count approved and stock updated." : "Count rejected. Stock is unchanged.");
  }
  return (
    <Modal title={decision === "approve" ? "Approve this count" : "Reject this count"} size="sm" onClose={onClose}
      footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn variant={decision === "approve" ? "primary" : "danger"} busy={a.busy} onClick={() => void submit()}>{decision === "approve" ? "Approve and update stock" : "Reject"}</Btn></>}>
      <div className="space-y-3">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <p className="text-sm text-[#14283F]"><span className="font-medium">{itemName}</span>: system {fmtQty(audit.system_qty)}, counted {fmtQty(audit.physical_qty)} (difference {audit.variance_qty > 0 ? "+" : ""}{fmtQty(audit.variance_qty)}).</p>
        {audit.reason ? <p className="text-sm text-[#64748B]">Reason given: {audit.reason}</p> : null}
        <TextAreaField label={decision === "approve" ? "Note (optional)" : "Why is it rejected?"} value={reason} onChange={setReason} rows={2} maxLength={500} />
      </div>
    </Modal>
  );
}
