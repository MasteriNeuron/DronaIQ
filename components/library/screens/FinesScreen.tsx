"use client";

import { useEffect, useState } from "react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { rupees } from "@/lib/modules/library/ui-logic";
import { newIdempotencyKey } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, ScreenHeader, SelectField, Status, TextAreaField, useAction, useNotice, useResource, when, day } from "@/components/inventory-procurement/kit";
import { CampusFilter, ServerPager, Stat, useCampuses } from "../shared";
import type { Caps, Fine } from "../types";
import { LibraryDocuments } from "./LibraryDocuments";

const PAGE = 20;

/** What the fine is waiting on, in the words a person at the desk would use. */
export function fineProgress(f: Fine): { label: string; value: string } {
  if (f.fine_status === "paid") return { label: "Paid", value: "paid" };
  if (f.fine_status === "waived") return { label: "Waived", value: "waived" };
  if (f.dispute?.status === "pending") return { label: "Disputed", value: "disputed" };
  if (f.collection?.status === "requested") return { label: "Fee request raised", value: "requested" };
  if (f.collection?.status === "queued" || f.collection?.status === "claimed") return { label: "With fee collection", value: "claimed" };
  return { label: "Unpaid", value: "pending" };
}

export function FinesScreen({ caps }: { caps: Caps }) {
  const campuses = useCampuses();
  const [status, setStatus] = useState("pending"); const [campus, setCampus] = useState(""); const [offset, setOffset] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { setOffset(0); }, [status, campus]);
  const r = useResource((signal) => api.fines({ status, campus_id: campus || undefined, limit: PAGE, offset }, { signal }), [status, campus, offset]);
  const [open, setOpen] = useState<Fine | null>(null);
  const notice = useNotice();
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const rows = r.data?.items ?? [];
  return (
    <>
      <ScreenHeader title="Fines & payments" description="A late or lost book creates a fine. It is paid through the school's fee collection, never twice: the library only marks it paid once the fee request is paid." />
      {notice.node}{r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4"><Stat label={status === "pending" ? "Unpaid" : status === "paid" ? "Paid" : "Waived"} value={rupees(r.data?.sum_paise ?? 0)} hint={`${r.data?.total ?? 0} loan${(r.data?.total ?? 0) === 1 ? "" : "s"}`} tone={status === "pending" && (r.data?.sum_paise ?? 0) > 0 ? "warn" : "neutral"} /></div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40"><SelectField label="Show" value={status} onChange={setStatus} options={[{ value: "pending", label: "Unpaid" }, { value: "paid", label: "Paid" }, { value: "waived", label: "Waived" }]} /></div>
        <CampusFilter campuses={campuses} value={campus} onChange={setCampus} />
      </div>
      <DataTable caption="Fines" loading={r.loading} rows={rows} rowKey={(f) => f.id} onRowClick={setOpen}
        empty={<EmptyNote>{status === "pending" ? "No unpaid fines. Everything is settled." : "Nothing to show."}</EmptyNote>}
        columns={[
          { key: "b", header: "Borrower", render: (f) => <span>{f.borrower_name ?? "—"}{f.admission_no ? <span className="block text-xs font-normal text-[#64748B]">{f.admission_no}</span> : null}</span> },
          { key: "t", header: "Book", render: (f) => <span>{f.title}<span className="block text-xs text-[#64748B]">{f.accession_no}</span></span> },
          { key: "d", header: "Due", hideOnMobile: true, render: (f) => day(f.due_on) },
          { key: "k", header: "Reason", hideOnMobile: true, render: (f) => <Status value={f.status} /> },
          { key: "a", header: "Amount", align: "right", render: (f) => rupees(f.fine_paise) },
          { key: "s", header: "Progress", render: (f) => { const p = fineProgress(f); return <Status value={p.value} label={p.label} />; } },
        ]} />
      <ServerPager total={r.data?.total ?? 0} offset={offset} limit={PAGE} onOffset={setOffset} />
      {open ? <FineDrawer fine={open} caps={caps} campuses={campuses} onClose={() => setOpen(null)} onChanged={(m) => { setOpen(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function FineDrawer({ fine, caps, campuses, onClose, onChanged }: { fine: Fine; caps: Caps; campuses: ReturnType<typeof useCampuses>; onClose: () => void; onChanged: (m: string) => void }) {
  const prog = fineProgress(fine);
  const [waive, setWaive] = useState(false); const [resolve, setResolve] = useState<null | boolean>(null); const [text, setText] = useState(""); const [err, setErr] = useState("");
  const a = useAction(); const [key] = useState(() => newIdempotencyKey("fine"));
  const canAct = fine.fine_status === "pending";
  const code = campuses.choices?.items.find((c) => c.id === fine.campus_id)?.code ?? "";
  async function submitWaive() {
    if (text.trim().length < 3) { setErr("Give the reason. It is kept in the audit trail."); return; }
    setErr(""); const ok = await a.run(() => api.waive(fine.id, text.trim())); if (ok) onChanged("The fine was waived and the borrower was told.");
  }
  async function submitResolve() {
    if (!text.trim()) { setErr("Add a note for the borrower and the record."); return; }
    setErr(""); const ok = await a.run(() => api.resolveDispute(fine.dispute!.id, resolve === true, text.trim()));
    if (ok) onChanged(resolve ? "The dispute was accepted and the fine waived." : "The dispute was rejected; the fine stands.");
  }
  async function send() { const ok = await a.run(() => api.requestCollection(fine.id, `loan-fine-${fine.id}-${key}`)); if (ok) onChanged("The fine was sent to fee collection. It will show as paid here when the fee request is paid."); }
  async function check() { const ok = await a.run(() => api.settleCollection(fine.collection!.fee_request_id!)); if (ok) onChanged("Payment confirmed. The fine is marked paid."); }
  return (
    <Modal title={fine.title} description={`${fine.borrower_name ?? "Borrower"} · ${rupees(fine.fine_paise)} · ${prog.label}`} size="lg" onClose={onClose}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <dl className="grid gap-x-8 gap-y-1.5 text-sm sm:grid-cols-2">
          {[["Copy", fine.accession_no], ["Due", day(fine.due_on)], ["Returned", fine.returned_on ? day(fine.returned_on) : "Not returned"], ["Why", fine.status === "returned" ? "Returned late" : `Marked ${fine.status}`], ["Campus", campuses.name(fine.campus_id)],
            ...(fine.fine_waiver_reason ? [["Waived because", fine.fine_waiver_reason]] : [])]
            .map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-[#64748B]">{k}</dt><dd className="text-right font-medium text-[#14283F]">{v}</dd></div>)}
        </dl>
        {fine.dispute ? <Banner tone={fine.dispute.status === "pending" ? "warning" : "info"}><span className="font-medium">Dispute ({fine.dispute.status}) · {when(fine.dispute.created_at)}</span><br />{fine.dispute.reason}</Banner> : null}
        {fine.collection ? <p className="text-sm text-[#475569]">Fee collection: <span className="font-medium">{fine.collection.status}</span>{fine.collection.correlation_ref ? <span className="text-xs text-[#64748B]"> · reference {fine.collection.correlation_ref}</span> : null}</p> : null}
        {canAct && (caps.approve || caps.record) ? (
          <div className="flex flex-wrap gap-2">
            {caps.record && !fine.collection && fine.dispute?.status !== "pending" ? <Btn busy={a.busy} onClick={() => void send()}>Send to fee collection</Btn> : null}
            {caps.record && fine.collection?.status === "requested" && fine.collection.fee_request_id ? <Btn variant="secondary" busy={a.busy} onClick={() => void check()}>Check payment</Btn> : null}
            {caps.approve && !fine.collection && !resolve && !waive ? <Btn variant="secondary" onClick={() => { setWaive(true); setText(""); }}>Waive fine</Btn> : null}
            {caps.approve && fine.dispute?.status === "pending" ? <><Btn variant="secondary" onClick={() => { setResolve(true); setText(""); }}>Accept dispute</Btn><Btn variant="secondary" onClick={() => { setResolve(false); setText(""); }}>Reject dispute</Btn></> : null}
          </div>
        ) : null}
        {fine.collection && caps.approve && canAct ? <p className="text-xs text-[#64748B]">A fine already with fee collection cannot be waived until that request is cancelled by the fee office.</p> : null}
        {waive || resolve !== null ? (
          <div className="space-y-2 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-3">
            <TextAreaField label={waive ? "Why is the fine waived?" : resolve ? "Note for accepting the dispute" : "Why is the dispute rejected?"} value={text} onChange={setText} error={err} required maxLength={waive ? 400 : 500} />
            <div className="flex gap-2"><Btn small busy={a.busy} onClick={() => void (waive ? submitWaive() : submitResolve())}>Confirm</Btn><Btn small variant="secondary" onClick={() => { setWaive(false); setResolve(null); setErr(""); }}>Cancel</Btn></div>
          </div>
        ) : null}
        <LibraryDocuments entityType={fine.dispute ? "dispute" : "loan"} entityId={fine.dispute ? fine.dispute.id : fine.id} canEdit={caps.manage} campusCode={code} />
      </div>
    </Modal>
  );
}
