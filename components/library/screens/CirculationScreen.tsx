"use client";

import { useEffect, useRef, useState } from "react";
import { Download, RotateCcw, ScanLine } from "lucide-react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { downloadPortalCsv } from "@/lib/portal/api";
import { addDays, checkIssueDraft, daysOverdue, estimateFine, loanState, rupees, todayIst } from "@/lib/modules/library/ui-logic";
import { newIdempotencyKey } from "@/lib/modules/inventory-procurement/ui-logic";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, ScreenHeader, SearchBox, SelectField, Status, TextField, day, useAction, useNotice, useResource } from "@/components/inventory-procurement/kit";
import { BorrowerPicker, CampusFilter, ServerPager, useCampuses, useDebounced } from "../shared";
import type { Caps, CopyLookup, Loan, Policy } from "../types";

const PAGE = 20;

export function CirculationScreen({ caps }: { caps: Caps }) {
  const campuses = useCampuses();
  const policy = useResource((signal) => api.policy({ signal }), []);
  const [q, setQ] = useState(""); const dq = useDebounced(q);
  const [status, setStatus] = useState("issued"); const [overdue, setOverdue] = useState(false); const [campus, setCampus] = useState(""); const [offset, setOffset] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- a new filter starts again at the first page
  useEffect(() => { setOffset(0); }, [dq, status, overdue, campus]);
  const loans = useResource((signal) => api.loans({ status: status || undefined, overdue, q: dq.trim() || undefined, campus_id: campus || undefined, limit: PAGE, offset }, { signal }), [dq, status, overdue, campus, offset]);
  const [returning, setReturning] = useState<Loan | null>(null);
  const renew = useAction(); const notice = useNotice(); const csv = useAction();
  const today = todayIst();
  async function doRenew(l: Loan) {
    const res = await renew.run(() => api.renew(l.id, newIdempotencyKey("renew")));
    if (res) { notice.say(`“${l.title}” was renewed.`); loans.reload(); }
  }
  async function exportCsv() { await csv.run(() => downloadPortalCsv(api.overdueCsvUrl, "library-overdue.csv")); }
  if (loans.error && !loans.data) return <PortalErrorState compact message={loans.error} onRetry={loans.reload} retrying={loans.loading} />;
  const rows = loans.data?.items ?? [];
  return (
    <>
      <ScreenHeader title="Issue & return" description="Scan the copy's barcode. The screen shows what to do with it. Limits, fines and the campus rule are checked again by the school's records when you confirm."
        actions={<Btn variant="secondary" busy={csv.busy} onClick={() => void exportCsv()}><Download className="h-4 w-4" aria-hidden="true" />Overdue list (CSV)</Btn>} />
      {notice.node}{renew.error ? <Banner tone="error">{renew.error}</Banner> : null}{csv.error ? <Banner tone="error">{csv.error}</Banner> : null}
      <ScanDesk caps={caps} policy={policy.data} onDone={(m) => { notice.say(m); loans.reload(); }} />
      <Panel title="Loans" description="Everything issued from the campuses you work at.">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <SearchBox value={q} onChange={setQ} placeholder="Search book, borrower, admission no., accession" />
          <div className="w-40"><SelectField label="Status" value={status} onChange={setStatus} placeholder="All" options={[{ value: "issued", label: "On loan" }, { value: "returned", label: "Returned" }, { value: "lost", label: "Lost" }, { value: "damaged", label: "Damaged" }]} /></div>
          <label className="mb-2 flex items-center gap-2 text-sm text-[#14283F]"><input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />Overdue only</label>
          <CampusFilter campuses={campuses} value={campus} onChange={setCampus} />
        </div>
        <DataTable caption="Loans" loading={loans.loading} rows={rows} rowKey={(l) => l.id}
          empty={<EmptyNote>{dq || overdue || status !== "issued" ? "No loan matches these filters." : "Nothing is out on loan right now."}</EmptyNote>}
          columns={[
            { key: "b", header: "Book", render: (l) => <span>{l.title}<span className="block text-xs text-[#64748B]">{l.accession_no}</span></span> },
            { key: "w", header: "Borrower", render: (l) => <span>{l.borrower_name ?? "—"}{l.admission_no ? <span className="block text-xs text-[#64748B]">{l.admission_no}</span> : null}</span> },
            { key: "i", header: "Issued", hideOnMobile: true, render: (l) => day(l.issued_on) },
            { key: "d", header: "Due", render: (l) => <span>{day(l.due_on)}{daysOverdue(l, today) ? <span className="block text-xs text-[#DC2626]">{daysOverdue(l, today)} day{daysOverdue(l, today) === 1 ? "" : "s"} late</span> : null}</span> },
            { key: "s", header: "Status", render: (l) => <Status value={loanState(l, today)} /> },
            { key: "f", header: "Fine", align: "right", render: (l) => (l.fine_paise ? <span>{rupees(l.fine_paise)} <Status value={l.fine_status} /></span> : "—") },
            { key: "a", header: "", render: (l) => (l.status === "issued" && caps.manage ? <span className="flex justify-end gap-1"><Btn small variant="ghost" onClick={() => void doRenew(l)} disabled={renew.busy}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Renew</Btn><Btn small variant="secondary" onClick={() => setReturning(l)}>Return</Btn></span> : null) },
          ]} />
        <ServerPager total={loans.data?.total ?? 0} offset={offset} limit={PAGE} onOffset={setOffset} />
      </Panel>
      {returning ? <ReturnModal loan={returning} policy={policy.data} onClose={() => setReturning(null)} onDone={(m) => { setReturning(null); notice.say(m); loans.reload(); }} /> : null}
    </>
  );
}

/** The scanner desk: a code in, what to do next out. */
function ScanDesk({ caps, policy, onDone }: { caps: Caps; policy: Policy | null; onDone: (m: string) => void }) {
  const [code, setCode] = useState(""); const input = useRef<HTMLInputElement>(null);
  const [found, setFound] = useState<CopyLookup | null>(null); const look = useAction();
  const [mode, setMode] = useState<"" | "issue" | "return">("");
  async function find() {
    if (!code.trim()) return;
    setFound(null); setMode("");
    const r = await look.run(() => api.lookupCopy(code.trim()));
    if (r) setFound(r);
  }
  function reset() { setFound(null); setMode(""); setCode(""); input.current?.focus(); }
  if (!caps.manage) return null;
  return (
    <Panel title="Scan a copy" description="Use the barcode scanner (it types the code and presses Enter), or type the accession number.">
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void find(); }}>
        <div className="min-w-[14rem] flex-1 sm:max-w-sm"><TextField label="Barcode or accession number" value={code} onChange={setCode} maxLength={60} /></div>
        <Btn type="submit" busy={look.busy} disabled={!code.trim()}><ScanLine className="h-4 w-4" aria-hidden="true" />Find copy</Btn>
        {found ? <Btn variant="ghost" onClick={reset}>Clear</Btn> : null}
      </form>
      <input ref={input} className="sr-only" tabIndex={-1} aria-hidden="true" readOnly />
      {look.error ? <div className="mt-3"><Banner tone="error">{look.error}</Banner></div> : null}
      {found ? (
        <div className="mt-4 space-y-3 rounded-lg border border-[#E2E8F0] bg-slate-50/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm"><span className="font-semibold text-[#14283F]">{found.title}</span> <span className="text-[#64748B]">· {found.author} · {found.accession_no}</span></p>
            <Status value={found.loan ? "issued" : found.status} label={found.loan ? "On loan" : undefined} />
          </div>
          {found.loan ? (
            <>
              <p className="text-sm text-[#475569]">On loan to <span className="font-medium text-[#14283F]">{found.loan.borrower_name ?? "a borrower"}</span>, due {day(found.loan.due_on)}.</p>
              {mode === "return" ? <InlineReturn loanId={found.loan.id} due={found.loan.due_on} policy={policy} onDone={(m) => { onDone(m); reset(); }} /> : <Btn onClick={() => setMode("return")}>Return this copy</Btn>}
            </>
          ) : found.reference_only ? <Banner tone="warning">This is a reference book. It is read in the library and cannot be lent.</Banner>
            : found.status !== "available" && found.status !== "reserved" ? <Banner tone="warning">This copy is {found.status.replace(/_/g, " ")} and cannot be issued.</Banner>
            : mode === "issue" ? <InlineIssue found={found} policy={policy} onDone={(m) => { onDone(m); reset(); }} />
            : <Btn onClick={() => setMode("issue")}>Issue this copy</Btn>}
        </div>
      ) : null}
    </Panel>
  );
}

function InlineIssue({ found, policy, onDone }: { found: CopyLookup; policy: Policy | null; onDone: (m: string) => void }) {
  const [who, setWho] = useState<{ type: "student" | "staff"; id: string; name: string } | null>(null);
  const [due, setDue] = useState(() => addDays(todayIst(), 14));
  const dueTouched = useRef(false);
  useEffect(() => { if (policy && !dueTouched.current) setDue(addDays(todayIst(), policy.loan_period_days)); }, [policy]);
  const [key] = useState(() => newIdempotencyKey("issue")); const a = useAction(); const [errs, setErrs] = useState<string[]>([]);
  async function issue() {
    const check = checkIssueDraft({ book_id: found.book_id, borrower: who ? { type: who.type, id: who.id } : null, accession_no: found.accession_no, due_on: due });
    setErrs(check.errors); if (!check.ok || !check.body) return;
    const res = await a.run(() => api.issue(check.body!, key));
    if (res) onDone(`“${found.title}” was issued to ${who!.name}, due ${day(due)}.${res.replayed ? " (This was already recorded; nothing was added twice.)" : ""}`);
  }
  return (
    <div className="space-y-3">
      {a.error ? <Banner tone="error">{a.error}</Banner> : null}
      {errs.length ? <Banner tone="error">{errs.join(" ")}</Banner> : null}
      <BorrowerPicker value={who} onChange={setWho} campusId={found.campus_id ?? undefined} />
      <div className="w-48"><TextField label="Due on" type="date" value={due} onChange={(v) => { dueTouched.current = true; setDue(v); }} required hint={policy ? `Usual loan: ${policy.loan_period_days} days` : undefined} /></div>
      <Btn busy={a.busy} onClick={() => void issue()}>Confirm issue</Btn>
    </div>
  );
}

function InlineReturn({ loanId, due, policy, onDone }: { loanId: string; due: string; policy: Policy | null; onDone: (m: string) => void }) {
  const [status, setStatus] = useState("returned"); const [date, setDate] = useState(todayIst()); const a = useAction();
  const fine = policy ? estimateFine(due, date, policy) : 0;
  async function ret() {
    const res = await a.run(() => api.returnLoan(loanId, { return_status: status, return_date: date }));
    if (res) onDone(res.fine_paise ? `Returned. A fine of ${rupees(res.fine_paise)} was assessed.` : status === "returned" ? "Returned. No fine." : `Recorded as ${status}.${res.fine_paise ? ` Charge: ${rupees(res.fine_paise)}.` : ""}`);
  }
  return (
    <div className="space-y-3">
      {a.error ? <Banner tone="error">{a.error}</Banner> : null}
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-40"><SelectField label="Condition" value={status} onChange={setStatus} options={[{ value: "returned", label: "Returned" }, { value: "damaged", label: "Damaged" }, { value: "lost", label: "Lost" }]} /></div>
        <div className="w-44"><TextField label="Returned on" type="date" value={date} onChange={setDate} /></div>
      </div>
      {fine > 0 && status === "returned" ? <Banner tone="warning">Late by {Math.max(0, Math.round((Date.parse(date) - Date.parse(due)) / 86_400_000))} days. About {rupees(fine)} will be charged.</Banner> : null}
      <Btn busy={a.busy} onClick={() => void ret()}>Confirm return</Btn>
    </div>
  );
}

function ReturnModal({ loan, policy, onClose, onDone }: { loan: Loan; policy: Policy | null; onClose: () => void; onDone: (m: string) => void }) {
  return (
    <Modal title={`Return “${loan.title}”`} description={`${loan.borrower_name ?? "Borrower"} · due ${day(loan.due_on)}`} size="sm" onClose={onClose}>
      <InlineReturn loanId={loan.id} due={loan.due_on} policy={policy} onDone={onDone} />
    </Modal>
  );
}

