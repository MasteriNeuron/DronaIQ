"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { fmtQty, isOwnRequest, labelFor } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, Panel, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, useTable, when } from "../kit";
import { itemOptions, locationOptions, useItems, useLocations } from "../lookups";
import type { Adjustment, Caps } from "../types";

const TYPES = [{ value: "adjustment_in", label: "Add stock (found, correction up)" }, { value: "adjustment_out", label: "Remove stock (lost, correction down)" }, { value: "damaged_writeoff", label: "Damaged write-off" }];

/** Requests and decisions are two different jobs and two different people, so they are two different panels. */
export function AdjustmentsScreen({ caps }: { caps: Caps }) {
  const items = useItems();
  const all = useResource((signal) => api.inventory.adjustments(undefined, { signal }), []);
  const [requesting, setRequesting] = useState(false);
  const [deciding, setDeciding] = useState<{ a: Adjustment; decision: "approve" | "reject" } | null>(null);
  const notice = useNotice();
  const name = new Map((items.data?.items ?? []).map((i) => [i.id, `${i.item_code} · ${i.name}`]));
  const rows = all.data?.items ?? [];
  const mine = rows.filter((a) => isOwnRequest(a.requested_by, caps.userId));
  const queue = rows.filter((a) => a.status === "pending" && !isOwnRequest(a.requested_by, caps.userId));
  const tm = useTable(mine as unknown as Record<string, unknown>[], ["reason", "txn_type", "status"], 6);
  const tq = useTable(rows as unknown as Record<string, unknown>[], ["reason", "txn_type", "status"], 8);
  const reload = () => { all.reload(); items.reload(); };
  const cols = (approveCol: boolean) => [
    { key: "w", header: "Requested", render: (a: Adjustment) => when(a.created_at) }, { key: "i", header: "Item", render: (a: Adjustment) => name.get(a.item_id) ?? "—" },
    { key: "t", header: "Type", render: (a: Adjustment) => labelFor(a.txn_type) }, { key: "q", header: "Qty", align: "right" as const, render: (a: Adjustment) => fmtQty(a.quantity) },
    { key: "r", header: "Reason", hideOnMobile: true, render: (a: Adjustment) => a.reason }, { key: "s", header: "Status", render: (a: Adjustment) => <Status value={a.status === "pending" ? "pending" : a.status} /> },
    ...(approveCol ? [{ key: "a", header: "", render: (a: Adjustment) => a.status !== "pending" ? (a.decision_note ? <span className="text-xs text-[#64748B]">{a.decision_note}</span> : null) : <span className="flex justify-end gap-1.5"><Btn small onClick={() => setDeciding({ a, decision: "approve" })}>Approve</Btn><Btn small variant="secondary" onClick={() => setDeciding({ a, decision: "reject" })}>Reject</Btn></span> }] : []),
  ];
  return (
    <>
      {notice.node}
      {all.error ? <PortalErrorState compact message={all.error} onRetry={all.reload} retrying={all.loading} /> : null}
      <Banner tone="info">An adjustment changes stock only after a <strong>different</strong> principal approves it. The person who asked can never approve their own request, and the database refuses it even if this screen were bypassed.</Banner>

      <Panel title="Your requests" description="Corrections you asked for, and what happened to them." action={caps.invWrite ? <Btn small onClick={() => setRequesting(true)}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Request an adjustment</Btn> : undefined}>
        <DataTable caption="Your adjustment requests" loading={all.loading} rows={tm.view.rows as unknown as Adjustment[]} rowKey={(a) => a.id} empty={<EmptyNote>You have not requested any adjustment.</EmptyNote>} columns={cols(false)} />
        <Pager p={tm.view} onPage={tm.setPage} />
      </Panel>

      {caps.invApprove ? (
        <Panel title="Waiting for your decision" description="Requests from other people. Approving posts the movement and updates stock in one step.">
          <DataTable caption="Adjustments waiting for a decision" loading={all.loading} rows={queue} rowKey={(a) => a.id} empty={<EmptyNote>Nothing is waiting for you.</EmptyNote>} columns={cols(true)} />
        </Panel>
      ) : <Banner tone="warning">Only a principal can approve or reject adjustments.</Banner>}

      <Panel title="All adjustments" description="Every request, with its outcome.">
        <DataTable caption="All adjustments" loading={all.loading} rows={tq.view.rows as unknown as Adjustment[]} rowKey={(a) => a.id} empty={<EmptyNote>No adjustments yet.</EmptyNote>}
          columns={[...cols(false), { key: "d", header: "Decided", hideOnMobile: true, render: (a) => a.status === "pending" ? "—" : (a.decision_note ?? "—") }]} />
        <Pager p={tq.view} onPage={tq.setPage} />
      </Panel>

      {requesting ? <RequestForm onClose={() => setRequesting(false)} onDone={(m) => { setRequesting(false); notice.say(m); reload(); }} /> : null}
      {deciding ? <DecideForm req={deciding.a} decision={deciding.decision} name={name.get(deciding.a.item_id) ?? "item"} onClose={() => setDeciding(null)} onDone={(m) => { setDeciding(null); notice.say(m); reload(); }} /> : null}
    </>
  );
}

function RequestForm({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const items = useItems(); const locs = useLocations();
  const [d, setD] = useState({ item_id: "", txn_type: "adjustment_out", quantity: "", location_id: "", reason: "" });
  const [err, setErr] = useState<Record<string, string>>({});
  const a = useAction();
  const set = (k: keyof typeof d) => (v: string) => setD((s) => ({ ...s, [k]: v }));
  const item = items.data?.items.find((i) => i.id === d.item_id);
  async function submit() {
    const x: Record<string, string> = {};
    if (!d.item_id) x.item_id = "Choose an item.";
    if (!(Number(d.quantity) > 0)) x.quantity = "Enter a quantity above zero.";
    if (d.reason.trim().length < 5) x.reason = "Explain why, in at least 5 characters.";
    setErr(x); if (Object.keys(x).length) return;
    const res = await a.run(() => api.inventory.requestAdjustment({ item_id: d.item_id, txn_type: d.txn_type, quantity: Number(d.quantity), location_id: d.location_id || null, reason: d.reason.trim() }));
    if (res) onDone("Request sent. Stock does not change until a different principal approves it.");
  }
  return (
    <Modal title="Request an adjustment" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void submit()}>Send for approval</Btn></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {a.error ? <div className="sm:col-span-2"><Banner tone="error">{a.error}</Banner></div> : null}
        <SelectField label="Type" value={d.txn_type} onChange={set("txn_type")} options={TYPES} required />
        <SelectField label="Item" value={d.item_id} onChange={set("item_id")} options={itemOptions(items.data?.items)} placeholder="Choose an item" error={err.item_id} required hint={item ? `${fmtQty(item.current_qty)} ${item.unit} on hand` : undefined} />
        <TextField label="Quantity" value={d.quantity} onChange={set("quantity")} inputMode="decimal" error={err.quantity} required />
        <SelectField label="Location" value={d.location_id} onChange={set("location_id")} options={locationOptions(locs.data?.items)} placeholder="Default location" />
        <div className="sm:col-span-2"><TextAreaField label="Reason" value={d.reason} onChange={set("reason")} error={err.reason} required rows={3} maxLength={500} placeholder="What happened, and how you know." /></div>
      </div>
    </Modal>
  );
}

function DecideForm({ req, decision, name, onClose, onDone }: { req: Adjustment; decision: "approve" | "reject"; name: string; onClose: () => void; onDone: (m: string) => void }) {
  const [note, setNote] = useState("");
  const a = useAction();
  async function submit() {
    const res = await a.run(() => api.inventory.decideAdjustment(req.id, { decision, ...(note.trim() ? { note: note.trim() } : {}) }));
    if (res) onDone(decision === "approve" ? "Approved. The movement was posted and stock updated." : "Rejected. Stock is unchanged.");
  }
  return (
    <Modal title={decision === "approve" ? "Approve adjustment" : "Reject adjustment"} size="sm" onClose={onClose}
      footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn variant={decision === "approve" ? "primary" : "danger"} busy={a.busy} onClick={() => void submit()}>{decision === "approve" ? "Approve and post" : "Reject"}</Btn></>}>
      <div className="space-y-3">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <p className="text-sm"><span className="font-medium text-[#14283F]">{labelFor(req.txn_type)}</span>: {fmtQty(req.quantity)} × {name}</p>
        <p className="text-sm text-[#64748B]">Reason: {req.reason}</p>
        <TextAreaField label="Note (optional)" value={note} onChange={setNote} rows={2} maxLength={500} />
      </div>
    </Modal>
  );
}
