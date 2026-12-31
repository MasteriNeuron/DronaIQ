"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { checkProposeDraft, checkReceiveDraft, receivableNow, rupees, type ProposeItemDraft } from "@/lib/modules/library/ui-logic";
import { newIdempotencyKey } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, ScreenHeader, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, day } from "@/components/inventory-procurement/kit";
import { ServerPager, useCampuses, type Campuses } from "../shared";
import { BookPicker } from "../shared";
import type { Acquisition, AcquisitionItem, Book, Caps, ReceivableLine } from "../types";
import { CampusPick, useCampusPick } from "./CatalogueScreen";
import { LibraryDocuments } from "./LibraryDocuments";

const PAGE = 15;

export function AcquisitionsScreen({ caps }: { caps: Caps }) {
  const campuses = useCampuses();
  const [status, setStatus] = useState(""); const [offset, setOffset] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { setOffset(0); }, [status]);
  const r = useResource((signal) => api.acquisitions({ status: status || undefined, limit: PAGE, offset }, { signal }), [status, offset]);
  const [adding, setAdding] = useState(false); const [open, setOpen] = useState<string | null>(null);
  const notice = useNotice();
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const rows = r.data?.items ?? [];
  const current = rows.find((x) => x.id === open) ?? null;
  return (
    <>
      <ScreenHeader title="Acquisitions" description="Ask to buy books here. Procurement approves the request, orders it and records the delivery; accepted copies are then added to the shelves from this page."
        actions={caps.manage ? <Btn onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Request books</Btn> : null} />
      {notice.node}{r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="w-52"><SelectField label="Show" value={status} onChange={setStatus} placeholder="All requests" options={[{ value: "pending", label: "Waiting for delivery" }, { value: "partially_received", label: "Partly received" }, { value: "received", label: "Received" }, { value: "closed", label: "Closed" }]} /></div>
      <DataTable caption="Acquisition requests" loading={r.loading} rows={rows} rowKey={(x) => x.id} onRowClick={(x) => setOpen(x.id)}
        empty={<EmptyNote>{status ? "No request has this status." : "No purchase requests yet. Request books to start one."}</EmptyNote>}
        columns={[
          { key: "i", header: "Indent", render: (x) => <span>{x.indent?.indent_no ?? "—"}<span className="block text-xs font-normal text-[#64748B]">{x.purpose ?? ""}</span></span> },
          { key: "b", header: "Books", render: (x) => x.items.map((i) => i.title).slice(0, 2).join(", ") + (x.items.length > 2 ? ` +${x.items.length - 2}` : "") },
          { key: "p", header: "Progress", render: (x) => `${x.items.reduce((s, i) => s + i.received_copies, 0)} of ${x.items.reduce((s, i) => s + i.requested_copies, 0)} copies` },
          { key: "o", header: "Order", hideOnMobile: true, render: (x) => x.orders.map((o) => o.po_no).join(", ") || "Not ordered yet" },
          { key: "v", header: "Value", align: "right", hideOnMobile: true, render: (x) => (x.indent ? rupees(x.indent.estimated_total_paise) : "—") },
          { key: "s", header: "Status", render: (x) => <Status value={x.status} /> },
        ]} />
      <ServerPager total={r.data?.total ?? 0} offset={offset} limit={PAGE} onOffset={setOffset} />
      {adding ? <Propose campuses={campuses} onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notice.say(m); r.reload(); }} /> : null}
      {current ? <Detail req={current} caps={caps} campuses={campuses} onClose={() => setOpen(null)} onChanged={(m) => { if (m) notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

const blankItem = (): ProposeItemDraft & { book: Book | null } => ({ book_id: "", copies: "1", price: "", book: null });

function Propose({ campuses, onClose, onDone }: { campuses: Campuses; onClose: () => void; onDone: (m: string) => void }) {
  const [items, setItems] = useState([blankItem()]); const [purpose, setPurpose] = useState(""); const [errs, setErrs] = useState<string[]>([]);
  const pick = useCampusPick(campuses); const a = useAction();
  const upd = (i: number, p: Partial<ReturnType<typeof blankItem>>) => setItems((s) => s.map((x, n) => (n === i ? { ...x, ...p } : x)));
  async function save() {
    const check = checkProposeDraft(items, purpose);
    const e = [...check.errors, ...(pick.missing ? ["Choose a campus."] : [])];
    setErrs(e); if (e.length) return;
    const res = await a.run(() => api.propose({ purpose: purpose.trim(), items: check.items, ...(pick.value ? { campus_id: pick.value } : {}) }));
    if (res) onDone(`Request ${res.indent?.indent_no ?? ""} was raised with procurement. You will be told when it is ordered and when goods arrive.`);
  }
  return (
    <Modal title="Request books" description="This raises a purchase indent in procurement. Budget checks and approvals happen there." size="lg" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void save()}>Send request</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {errs.length ? <Banner tone="error"><ul className="list-disc pl-4">{errs.map((x) => <li key={x}>{x}</li>)}</ul></Banner> : null}
        <TextAreaField label="What is this purchase for?" value={purpose} onChange={setPurpose} rows={2} required maxLength={500} placeholder="e.g. Class 8 science reference books for the reading room" />
        <CampusPick pick={pick} />
        <ul className="space-y-3">
          {items.map((it, i) => (
            <li key={i} className="space-y-2 rounded-lg border border-[#E2E8F0] p-3">
              <BookPicker label={`Book ${i + 1}`} value={it.book} onChange={(b) => upd(i, { book: b, book_id: b?.id ?? "" })} campusId={pick.value || undefined} required />
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <TextField label="Copies" value={it.copies} onChange={(v) => upd(i, { copies: v })} inputMode="numeric" />
                <TextField label="Price per copy (₹)" value={it.price} onChange={(v) => upd(i, { price: v })} inputMode="decimal" placeholder="250" />
                {items.length > 1 ? <Btn variant="ghost" className="self-end" onClick={() => setItems((s) => s.filter((_, n) => n !== i))} aria-label={`Remove book ${i + 1}`}><Trash2 className="h-4 w-4" aria-hidden="true" /></Btn> : null}
              </div>
            </li>
          ))}
        </ul>
        <Btn variant="secondary" small onClick={() => setItems((s) => [...s, blankItem()])}><Plus className="h-3.5 w-3.5" aria-hidden="true" />Add another book</Btn>
        <p className="text-xs text-[#64748B]">A book must already be in the catalogue. Add it first with 0 copies if it is new; the copies are added when the goods arrive.</p>
      </div>
    </Modal>
  );
}

function Detail({ req, caps, campuses, onClose, onChanged }: { req: Acquisition; caps: Caps; campuses: Campuses; onClose: () => void; onChanged: (m?: string) => void }) {
  const [receiving, setReceiving] = useState<AcquisitionItem | null>(null); const [closing, setClosing] = useState(false);
  const open = req.status !== "closed" && req.status !== "received";
  return (
    <Modal title={`Request ${req.indent?.indent_no ?? ""}`} description={req.purpose ?? undefined} size="xl" onClose={onClose}>
      <div className="space-y-5">
        <p className="flex flex-wrap items-center gap-2 text-sm text-[#475569]"><Status value={req.status} />{req.indent ? <span>Indent {req.indent.indent_no} · <Status value={req.indent.status} /></span> : null}{req.orders.length ? <span>Orders: {req.orders.map((o) => `${o.po_no} (${o.status.replace(/_/g, " ")})`).join(", ")}</span> : null}</p>
        {req.status === "closed" && req.close_reason ? <Banner tone="info">Closed: {req.close_reason}</Banner> : null}
        <DataTable caption="Books in this request" rows={req.items} rowKey={(i) => i.id} empty={null}
          columns={[
            { key: "t", header: "Book", render: (i) => <span>{i.title}<span className="block text-xs text-[#64748B]">{i.author}</span></span> },
            { key: "r", header: "Asked", align: "right", render: (i) => i.requested_copies },
            { key: "o", header: "Ordered", align: "right", render: (i) => i.ordered_qty },
            { key: "a", header: "Accepted", align: "right", render: (i) => i.accepted_qty },
            { key: "x", header: "Rejected", align: "right", render: (i) => (Number(i.rejected_qty) ? <span className="text-[#DC2626]">{i.rejected_qty}</span> : "—") },
            { key: "s", header: "On shelf", align: "right", render: (i) => i.received_copies },
            { key: "b", header: "", render: (i) => (caps.manage && req.status !== "closed" && Number(i.accepted_qty) > i.received_copies ? <Btn small onClick={() => setReceiving(i)}>Add to shelves</Btn> : null) },
          ]} />
        {open && caps.approve ? <div><Btn variant="secondary" onClick={() => setClosing(true)}>Close this request</Btn><p className="mt-1 text-xs text-[#64748B]">Close it when the rest of the order will not arrive. No more copies can be added after that.</p></div> : null}
        <LibraryDocuments entityType="acquisition" entityId={req.id} canEdit={caps.manage} campusCode={campuses.choices?.items.find((c) => c.id === req.campus_id)?.code ?? ""} />
      </div>
      {receiving ? <Receive item={receiving} onClose={() => setReceiving(null)} onDone={(m) => { setReceiving(null); onChanged(m); }} /> : null}
      {closing ? <Close id={req.id} onClose={() => setClosing(false)} onDone={() => { setClosing(false); onChanged("The request was closed."); onClose(); }} /> : null}
    </Modal>
  );
}

function Receive({ item, onClose, onDone }: { item: AcquisitionItem; onClose: () => void; onDone: (m: string) => void }) {
  const r = useResource((signal) => api.receivable(item.id, { signal }), [item.id]);
  const [copies, setCopies] = useState<Record<string, string>>({}); const [errs, setErrs] = useState<Record<string, string>>({});
  const keysRef = useRef<Record<string, string>>({}); const a = useAction();
  const lines = r.data?.lines ?? [];
  const keyFor = (id: string) => (keysRef.current[id] ??= newIdempotencyKey("recv"));
  async function save(l: ReceivableLine) {
    const c = checkReceiveDraft(copies[l.goods_receipt_line_id] ?? "", l);
    if (!c.ok) { setErrs((s) => ({ ...s, [l.goods_receipt_line_id]: c.error })); return; }
    setErrs((s) => ({ ...s, [l.goods_receipt_line_id]: "" }));
    const res = await a.run(() => api.receive(item.id, { goods_receipt_line_id: l.goods_receipt_line_id, copies: c.copies, idempotency_key: keyFor(l.goods_receipt_line_id) }));
    if (res) { delete keysRef.current[l.goods_receipt_line_id]; setCopies((s) => ({ ...s, [l.goods_receipt_line_id]: "" })); onDone(`${c.copies} cop${c.copies === 1 ? "y" : "ies"} of “${item.title}” ${c.copies === 1 ? "was" : "were"} added to the shelves.`); }
  }
  return (
    <Modal title={`Add “${item.title}” to the shelves`} description="Only goods that procurement accepted can be added. Rejected goods never become library stock." size="lg" onClose={onClose}>
      <div className="space-y-3">
        {r.error ? <Banner tone="error">{r.error}</Banner> : null}{a.error ? <Banner tone="error">{a.error}</Banner> : null}
        {r.loading && !r.data ? <p className="text-sm text-[#64748B]" role="status">Loading deliveries…</p> : null}
        {r.data && lines.length === 0 ? <EmptyNote>Nothing has been delivered for this book yet. When procurement records a goods receipt, it appears here.</EmptyNote> : null}
        <ul className="space-y-3">
          {lines.map((l) => {
            const left = receivableNow(l);
            return (
              <li key={l.goods_receipt_line_id} className="rounded-lg border border-[#E2E8F0] p-3">
                <p className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium text-[#14283F]">Delivery {l.grn_no} · {day(l.received_on)} · order {l.po_no}</span><Status value={l.inspection_status} /></p>
                <p className="mt-1 text-sm text-[#475569]">Arrived {l.received_qty} · accepted <span className="font-medium text-[#15803D]">{l.accepted_qty}</span> · rejected <span className={Number(l.rejected_qty) ? "font-medium text-[#DC2626]" : ""}>{l.rejected_qty}</span>{l.rejection_reason ? ` (${l.rejection_reason})` : ""} · already on shelves {l.library_received}</p>
                {l.receivable && left > 0 ? (
                  <div className="mt-2 flex flex-wrap items-end gap-2">
                    <div className="w-40"><TextField label={`Copies to add (up to ${left})`} value={copies[l.goods_receipt_line_id] ?? ""} onChange={(v) => setCopies((s) => ({ ...s, [l.goods_receipt_line_id]: v }))} error={errs[l.goods_receipt_line_id]} inputMode="numeric" /></div>
                    <Btn busy={a.busy} onClick={() => void save(l)}>Add copies</Btn>
                  </div>
                ) : <p className="mt-1 text-xs text-[#64748B]">{l.inspection_status === "rejected" ? "This delivery was rejected, so nothing can be added." : left === 0 ? "Everything accepted on this line is already on the shelves." : "This line cannot be received yet."}</p>}
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}

function Close({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""); const [err, setErr] = useState(""); const a = useAction();
  async function save() { if (reason.trim().length < 5) { setErr("Give a reason of at least a few words."); return; } setErr(""); const ok = await a.run(() => api.closeAcquisition(id, reason.trim())); if (ok) onDone(); }
  return (
    <Modal title="Close this request" size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Keep open</Btn><Btn variant="danger" busy={a.busy} onClick={() => void save()}>Close request</Btn></>}>
      <div className="space-y-3">{a.error ? <Banner tone="error">{a.error}</Banner> : null}<TextAreaField label="Why is it being closed?" value={reason} onChange={setReason} error={err} required maxLength={300} /></div>
    </Modal>
  );
}

