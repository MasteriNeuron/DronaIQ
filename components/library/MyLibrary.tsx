"use client";

import { useState } from "react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { daysOverdue, loanState } from "@/lib/modules/library/ui-logic";
import { newIdempotencyKey } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "./api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, SelectField, Status, TextAreaField, day, useAction, useNotice, useResource } from "@/components/inventory-procurement/kit";
import type { Caps, Loan, Reservation } from "./types";
import { CatalogueScreen } from "./screens/CatalogueScreen";
import { DigitalScreen } from "./screens/DigitalScreen";
import { rupees } from "@/lib/modules/library/ui-logic";

type Tab = "loans" | "reservations" | "catalogue" | "digital";
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [{ id: "loans", label: "My books" }, { id: "reservations", label: "Reservations" }, { id: "catalogue", label: "Find a book" }, { id: "digital", label: "Digital library" }];

/** Self-service library for a student, a parent (verified children only) or a teacher. The server decides what each person may see. */
export function MyLibrary({ userId, role, canRead }: { userId: string; role: string; canRead: boolean }) {
  const [tab, setTab] = useState<Tab>("loans");
  const caps: Caps = { userId, role, manage: false, approve: false, record: false, self: true };
  if (!canRead) return <p className="rounded-lg border border-[#E2E8F0] bg-white p-4 text-sm text-[#475569]" role="alert">Your account does not include the library.</p>;
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <header><h1 className="text-xl font-semibold text-[#14283F] sm:text-2xl">My library</h1><p className="mt-1 text-sm text-[#64748B]">Books you have, books you are waiting for, and the digital library.</p></header>
      <nav aria-label="Library sections" className="-mx-1 overflow-x-auto px-1">
        <ul className="flex min-w-max gap-1 border-b border-[#E2E8F0]">
          {TABS.map((t) => <li key={t.id}><button type="button" onClick={() => setTab(t.id)} aria-current={tab === t.id ? "page" : undefined} className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium ${tab === t.id ? "border-[#167C80] text-[#167C80]" : "border-transparent text-[#64748B] hover:text-[#14283F]"}`}>{t.label}</button></li>)}
        </ul>
      </nav>
      {tab === "loans" ? <Loans /> : tab === "reservations" ? <Reservations /> : tab === "catalogue" ? <CatalogueScreen caps={caps} /> : <DigitalScreen caps={caps} selfView />}
    </div>
  );
}

function Loans() {
  const r = useResource((signal) => api.loans({ limit: 100 }, { signal }), []);
  const [who, setWho] = useState("");
  const [disputing, setDisputing] = useState<Loan | null>(null);
  const act = useAction(); const notice = useNotice();
  async function renew(l: Loan) {
    const ok = await act.run(() => api.renew(l.id, newIdempotencyKey("renew")));
    if (ok) { notice.say(`“${l.title}” was renewed.`); r.reload(); }
  }
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const all = r.data?.items ?? [];
  const names = [...new Set(all.map((l) => l.borrower_name).filter((n): n is string => !!n))];
  const rows = all.filter((l) => !who || l.borrower_name === who);
  return (
    <>
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}
      {names.length > 1 ? <div className="w-60"><SelectField label="Whose books" value={who} onChange={setWho} placeholder="Everyone" options={names.map((n) => ({ value: n, label: n }))} /></div> : null}
      <DataTable caption="My books" loading={r.loading} rows={rows} rowKey={(l) => l.id} empty={<EmptyNote>Nothing is borrowed right now. Find a book to borrow it from the library desk.</EmptyNote>}
        columns={[
          { key: "t", header: "Book", render: (l) => <span>{l.title}<span className="block text-xs text-[#64748B]">{l.author}{names.length > 1 && l.borrower_name ? ` · ${l.borrower_name}` : ""}</span></span> },
          { key: "d", header: "Due", render: (l) => <span>{day(l.due_on)}{!l.returned_on && loanState(l) === "overdue" ? <span className="block text-xs text-[#DC2626]">{daysOverdue(l)} days late</span> : null}</span> },
          { key: "s", header: "Status", render: (l) => <Status value={l.returned_on ? "returned" : loanState(l)} /> },
          { key: "f", header: "Fine", align: "right", render: (l) => (l.fine_paise ? <span>{rupees(l.fine_paise)}<span className="block text-xs text-[#64748B]">{l.fine_status.replace(/_/g, " ")}</span></span> : "—") },
          { key: "a", header: "", render: (l) => (
            <span className="flex justify-end gap-1">
              {!l.returned_on ? <Btn small variant="secondary" disabled={act.busy} onClick={() => void renew(l)}>Renew</Btn> : null}
              {l.fine_paise > 0 && l.fine_status === "pending" ? <Btn small variant="ghost" onClick={() => setDisputing(l)}>Question this fine</Btn> : null}
            </span>) },
        ]} />
      {disputing ? <Dispute loan={disputing} onClose={() => setDisputing(null)} onDone={() => { setDisputing(null); notice.say("The library has your question and will reply."); r.reload(); }} /> : null}
    </>
  );
}

function Dispute({ loan, onClose, onDone }: { loan: Loan; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(""); const [err, setErr] = useState(""); const a = useAction();
  async function save() { if (reason.trim().length < 5) { setErr("Please tell the library why, in a few words."); return; } setErr(""); const ok = await a.run(() => api.openDispute(loan.id, reason.trim())); if (ok) onDone(); }
  return (
    <Modal title="Question this fine" description={`${loan.title} · ${rupees(loan.fine_paise)}`} size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void save()}>Send</Btn></>}>
      <div className="space-y-3">{a.error ? <Banner tone="error">{a.error}</Banner> : null}<TextAreaField label="What is wrong with it?" value={reason} onChange={setReason} error={err} required maxLength={500} /></div>
    </Modal>
  );
}

function Reservations() {
  const r = useResource((signal) => api.reservations({ limit: 100 }, { signal }), []);
  const act = useAction(); const notice = useNotice();
  async function cancel(x: Reservation) { const ok = await act.run(() => api.cancelReservation(x.id)); if (ok) { notice.say("The reservation was cancelled."); r.reload(); } }
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const rows = (r.data?.items ?? []).filter((x) => x.status === "queued" || x.status === "ready_for_pickup");
  return (
    <Panel title="Waiting for a book" description="You are told as soon as a book is ready. Collect it from the library before the hold ends.">
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}
      <DataTable caption="My reservations" loading={r.loading} rows={rows} rowKey={(x) => x.id} empty={<EmptyNote>You are not waiting for any book. Find a book and reserve it when no copy is free.</EmptyNote>}
        columns={[
          { key: "t", header: "Book", render: (x) => <span>{x.title}<span className="block text-xs text-[#64748B]">{x.author}{x.borrower_name ? ` · ${x.borrower_name}` : ""}</span></span> },
          { key: "s", header: "Status", render: (x) => (x.status === "ready_for_pickup" ? <Status value={x.status} label="Ready to collect" /> : <span><Status value={x.status} label="In the queue" />{x.queue_position ? <span className="ml-1 text-xs text-[#64748B]">#{x.queue_position}</span> : null}</span>) },
          { key: "e", header: "Collect by", hideOnMobile: true, render: (x) => (x.expires_on ? day(x.expires_on) : "—") },
          { key: "a", header: "", render: (x) => <Btn small variant="ghost" disabled={act.busy} onClick={() => void cancel(x)}>Cancel</Btn> },
        ]} />
    </Panel>
  );
}
