"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { addDays, todayIst } from "@/lib/modules/library/ui-logic";
import { newIdempotencyKey } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, ScreenHeader, SelectField, Status, TextField, day, useAction, useNotice, useResource } from "@/components/inventory-procurement/kit";
import { BookPicker, BorrowerPicker, CampusFilter, ServerPager, useCampuses } from "../shared";
import type { Book, Caps, Reservation } from "../types";

const PAGE = 20;

export function ReservationsScreen({ caps }: { caps: Caps }) {
  const campuses = useCampuses();
  const [status, setStatus] = useState("active"); const [campus, setCampus] = useState(""); const [offset, setOffset] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { setOffset(0); }, [status, campus]);
  const r = useResource((signal) => api.reservations({ status: status === "active" ? undefined : status || undefined, campus_id: campus || undefined, limit: status === "active" ? 100 : PAGE, offset: status === "active" ? 0 : offset }, { signal }), [status, campus, offset]);
  const [adding, setAdding] = useState(false); const [collecting, setCollecting] = useState<Reservation | null>(null);
  const act = useAction(); const notice = useNotice();
  async function cancel(x: Reservation) { const ok = await act.run(() => api.cancelReservation(x.id)); if (ok) { notice.say("The reservation was cancelled. The next person in the queue, if any, has been moved up."); r.reload(); } }
  async function expire() { const ok = await act.run(() => api.expireReservations()); if (ok) { notice.say("Reservations that were not collected in time were released."); r.reload(); } }
  if (r.error && !r.data) return <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} />;
  const all = r.data?.items ?? [];
  const rows = status === "active" ? all.filter((x) => x.status === "queued" || x.status === "ready_for_pickup") : all;
  return (
    <>
      <ScreenHeader title="Reservations" description="A reserved book is held for the first person in the queue and they are told when it is ready. If it is not collected in time, it moves on."
        actions={<>
          {caps.manage ? <Btn variant="secondary" busy={act.busy} onClick={() => void expire()}>Release uncollected</Btn> : null}
          {caps.manage ? <Btn onClick={() => setAdding(true)}><Plus className="h-4 w-4" aria-hidden="true" />Reserve for someone</Btn> : null}
        </>} />
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}{r.error ? <PortalErrorState compact message={r.error} onRetry={r.reload} retrying={r.loading} /> : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-48"><SelectField label="Show" value={status} onChange={setStatus} options={[{ value: "active", label: "Waiting or ready" }, { value: "queued", label: "In the queue" }, { value: "ready_for_pickup", label: "Ready to collect" }, { value: "fulfilled", label: "Collected" }, { value: "cancelled", label: "Cancelled" }, { value: "expired", label: "Expired" }]} /></div>
        <CampusFilter campuses={campuses} value={campus} onChange={setCampus} />
      </div>
      <DataTable caption="Reservations" loading={r.loading} rows={rows} rowKey={(x) => x.id} empty={<EmptyNote>{status === "active" ? "Nobody is waiting for a book." : "No reservation matches."}</EmptyNote>}
        columns={[
          { key: "b", header: "Book", render: (x) => <span>{x.title}<span className="block text-xs text-[#64748B]">{x.author}</span></span> },
          { key: "w", header: "For", render: (x) => x.borrower_name ?? "—" },
          { key: "s", header: "Status", render: (x) => <span><Status value={x.status} />{x.status === "queued" && x.queue_position ? <span className="ml-1 text-xs text-[#64748B]">#{x.queue_position}</span> : null}</span> },
          { key: "e", header: "Hold until", hideOnMobile: true, render: (x) => (x.expires_on ? day(x.expires_on) : "—") },
          { key: "a", header: "", render: (x) => (
            <span className="flex justify-end gap-1">
              {caps.manage && x.status === "ready_for_pickup" ? <Btn small onClick={() => setCollecting(x)}>Issue to borrower</Btn> : null}
              {(x.status === "queued" || x.status === "ready_for_pickup") ? <Btn small variant="ghost" onClick={() => void cancel(x)} disabled={act.busy}>Cancel</Btn> : null}
            </span>) },
        ]} />
      {status !== "active" ? <ServerPager total={r.data?.total ?? 0} offset={offset} limit={PAGE} onOffset={setOffset} /> : null}
      {adding ? <ReserveFor onClose={() => setAdding(false)} onDone={(m) => { setAdding(false); notice.say(m); r.reload(); }} /> : null}
      {collecting ? <Collect res={collecting} onClose={() => setCollecting(null)} onDone={(m) => { setCollecting(null); notice.say(m); r.reload(); }} /> : null}
    </>
  );
}

function ReserveFor({ onClose, onDone }: { onClose: () => void; onDone: (m: string) => void }) {
  const [book, setBook] = useState<Book | null>(null); const [who, setWho] = useState<{ type: "student" | "staff"; id: string; name: string } | null>(null);
  const [key] = useState(() => newIdempotencyKey("reserve")); const a = useAction();
  async function save() {
    if (!book || !who) return;
    const res = await a.run(() => api.reserve({ book_id: book.id, borrower_type: who.type, student_id: who.type === "student" ? who.id : null, staff_id: who.type === "staff" ? who.id : null }, key));
    if (res) onDone(`“${book.title}” is reserved for ${who.name}.`);
  }
  return (
    <Modal title="Reserve for someone" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} disabled={!book || !who} onClick={() => void save()}>Reserve</Btn></>}>
      <div className="space-y-4">
        {a.error ? <Banner tone="error">{a.error}</Banner> : null}
        <BookPicker value={book} onChange={setBook} required />
        <BorrowerPicker value={who} onChange={setWho} campusId={book?.campus_id ?? undefined} />
      </div>
    </Modal>
  );
}

function Collect({ res, onClose, onDone }: { res: Reservation; onClose: () => void; onDone: (m: string) => void }) {
  const policy = useResource((signal) => api.policy({ signal }), []);
  const [due, setDue] = useState(addDays(todayIst(), 14)); const [touched, setTouched] = useState(false);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { if (policy.data && !touched) setDue(addDays(todayIst(), policy.data.loan_period_days)); }, [policy.data, touched]);
  const [key] = useState(() => newIdempotencyKey("collect")); const a = useAction();
  async function issue() {
    if (due <= todayIst()) { a.setError("The due date must be after today."); return; }
    const res2 = await a.run(() => api.issue({ book_id: res.book_id, borrower_type: res.borrower_type, student_id: res.student_id, staff_id: res.staff_id, due_on: due, reservation_id: res.id }, key));
    if (res2) onDone(`The held copy of “${res.title}” was issued to ${res.borrower_name ?? "the borrower"}.`);
  }
  return (
    <Modal title={`Issue “${res.title}”`} description={`Held for ${res.borrower_name ?? "the borrower"}. The copy that was set aside is used.`} size="sm" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn busy={a.busy} onClick={() => void issue()}>Confirm issue</Btn></>}>
      <div className="space-y-3">{a.error ? <Banner tone="error">{a.error}</Banner> : null}<TextField label="Due on" type="date" value={due} onChange={(v) => { setTouched(true); setDue(v); }} required /></div>
    </Modal>
  );
}
