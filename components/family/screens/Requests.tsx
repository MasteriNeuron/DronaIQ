"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { api } from "../api";
import { WithChild, type ChildState } from "../Child";
import type { Child, Leave } from "../types";
import { TICKET_CATEGORY_LABEL, TICKET_KIND_LABEL, checkLeaveDraft, leaveDays, newKey, todayIst } from "@/lib/modules/family/ui-logic";
import { Banner, Btn, EmptyNote, Modal, Panel, ScreenHeader, SelectField, Status, TextAreaField, TextField, day, useAction, useNotice, useResource, when } from "@/components/inventory-procurement/kit";
import { PortalErrorState } from "@/components/portal/PortalErrorState";

type Role = "parent" | "student";
const Load = ({ error, retry }: { error: string; retry: () => void }) => <PortalErrorState compact message={error} onRetry={retry} />;

export function LeaveScreen({ state, role }: { state: ChildState; role: Role }) {
  return <WithChild state={state}>{(c) => <LeavePanel c={c} role={role} />}</WithChild>;
}
function LeavePanel({ c, role }: { c: Child; role: Role }) {
  const r = useResource((s) => api.leave(c.student_id, { signal: s }), [c.student_id]);
  const [open, setOpen] = useState(false);
  const act = useAction();
  const note = useNotice();
  const items = r.data?.items ?? [];
  const cancel = (l: Leave) => act.run(async () => { await api.cancelLeave(l.id); note.say("Leave request cancelled."); r.reload(); });
  return (
    <>
      <ScreenHeader title="Leave" description={role === "parent" ? "Tell the school when your child will be away." : "Leave your parent has applied for you."} actions={role === "parent" ? <Btn onClick={() => setOpen(true)}>Apply for leave</Btn> : undefined} />
      {note.node}
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <div className="h-32 animate-pulse rounded-xl bg-slate-100" aria-busy="true" aria-label="Loading" /> : items.length === 0 ? <EmptyNote>No leave requests yet.</EmptyNote> : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{items.map((l) => (
          <li key={l.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium text-[#14283F]">{day(l.from_date)}{l.to_date !== l.from_date ? ` to ${day(l.to_date)}` : ""} · {leaveDays(l)} day{leaveDays(l) > 1 ? "s" : ""}</p>
              <p className="mt-0.5 text-[#475569]">{l.reason}</p>{l.decision_note ? <p className="mt-0.5 text-xs text-[#64748B]">School note: {l.decision_note}</p> : null}
              <p className="mt-0.5 text-xs text-[#94A3B8]">Sent {when(l.created_at)}</p></div>
            <div className="flex items-center gap-2"><Status value={l.status} />{role === "parent" && l.status === "pending" ? <Btn variant="secondary" small onClick={() => cancel(l)} disabled={act.busy}>Cancel</Btn> : null}</div>
          </li>
        ))}</ul>
      )}
      {open ? <LeaveForm c={c} onClose={() => setOpen(false)} onDone={() => { setOpen(false); note.say("Leave request sent to the school."); r.reload(); }} /> : null}
    </>
  );
}
function LeaveForm({ c, onClose, onDone }: { c: Child; onClose: () => void; onDone: () => void }) {
  const today = todayIst();
  const [from, setFrom] = useState(today); const [to, setTo] = useState(today); const [reason, setReason] = useState("");
  const [shown, setShown] = useState(false);
  const key = useRef(newKey("leave"));
  const act = useAction();
  const v = checkLeaveDraft({ from, to, reason }, today);
  const e = (k: string) => (shown ? v.errors[k] : undefined);
  const send = () => { setShown(true); if (!v.ok) return; void act.run(async () => { await api.askLeave({ student_id: c.student_id, from_date: from, to_date: to, reason: reason.trim() }, key.current); onDone(); }); };
  return (
    <Modal title={`Apply for leave: ${c.full_name}`} onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn onClick={send} busy={act.busy}>Send request</Btn></>}>
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <div className="grid gap-3 sm:grid-cols-2"><TextField label="First day" type="date" value={from} onChange={(x) => { setFrom(x); if (to < x) setTo(x); }} error={e("from")} required /><TextField label="Last day" type="date" value={to} onChange={setTo} error={e("to")} required /></div>
      <TextAreaField label="Reason" value={reason} onChange={setReason} error={e("reason")} maxLength={500} required hint="The class teacher and office can see this." />
    </Modal>
  );
}

export function RequestsScreen({ state }: { state: ChildState }) {
  return <WithChild state={state}>{(c) => <Requests c={c} />}</WithChild>;
}
function Requests({ c }: { c: Child }) {
  const t = useResource((s) => api.tickets({ signal: s }), []);
  const certs = useResource((s) => api.certRequests({ signal: s }), []);
  const [open, setOpen] = useState(false);
  const note = useNotice();
  const certItems = Array.isArray(certs.data) ? certs.data : certs.data?.items ?? [];
  return (
    <>
      <ScreenHeader title="Requests and complaints" description="Track what you have sent to the school." actions={<Btn onClick={() => setOpen(true)}>New request</Btn>} />
      {note.node}
      <Panel title="Complaints, feedback and suggestions">
        {t.error && !t.data ? <Load error={t.error} retry={t.reload} /> : (t.data?.items ?? []).length === 0 ? <EmptyNote>Nothing sent yet.</EmptyNote> : (
          <ul className="divide-y divide-[#E2E8F0]">{(t.data?.items ?? []).map((x) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span><span className="font-medium text-[#14283F]">{x.subject}</span><span className="block text-xs text-[#64748B]">{x.ticket_no} · {TICKET_CATEGORY_LABEL[x.category] ?? x.category} · {when(x.created_at)}</span></span><Status value={x.status} /></li>)}</ul>
        )}
      </Panel>
      <Panel title="Certificate and document requests" action={<Link href="/portal/documents" className="text-xs font-medium text-[#167C80] underline">Documents and certificates</Link>}>
        {certs.error && !certs.data ? <Load error={certs.error} retry={certs.reload} /> : certItems.length === 0 ? <EmptyNote>No certificate requests.</EmptyNote> : (
          <ul className="divide-y divide-[#E2E8F0]">{certItems.map((x) => <li key={x.id} className="flex items-center justify-between gap-2 py-2 text-sm"><span className="text-[#14283F]">{x.type_label ?? x.certificate_type ?? "Certificate"} <span className="text-xs text-[#64748B]">{when(x.created_at)}</span></span><Status value={x.status} /></li>)}</ul>
        )}
      </Panel>
      {open ? <TicketForm c={c} onClose={() => setOpen(false)} onDone={() => { setOpen(false); note.say("Sent to the school. You can follow it here."); t.reload(); }} /> : null}
    </>
  );
}
function TicketForm({ c, onClose, onDone }: { c: Child; onClose: () => void; onDone: () => void }) {
  const [kind, setKind] = useState("complaint"); const [category, setCategory] = useState("administration"); const [subject, setSubject] = useState(""); const [body, setBody] = useState("");
  const [shown, setShown] = useState(false);
  const act = useAction();
  const err = { subject: subject.trim().length < 3 ? "Add a short subject." : undefined, body: body.trim().length < 5 ? "Tell us a little more." : undefined };
  const send = () => { setShown(true); if (err.subject || err.body) return; void act.run(async () => { await api.newTicket({ kind, category, subject: subject.trim(), body: body.trim(), student_id: c.student_id }); onDone(); }); };
  return (
    <Modal title="New request" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn onClick={send} busy={act.busy}>Send</Btn></>}>
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Type" value={kind} onChange={setKind} options={Object.entries(TICKET_KIND_LABEL).map(([value, label]) => ({ value, label }))} />
        <SelectField label="About" value={category} onChange={setCategory} options={Object.entries(TICKET_CATEGORY_LABEL).map(([value, label]) => ({ value, label }))} />
      </div>
      <TextField label="Subject" value={subject} onChange={setSubject} maxLength={200} error={shown ? err.subject : undefined} required />
      <TextAreaField label="Details" value={body} onChange={setBody} maxLength={4000} error={shown ? err.body : undefined} required hint={`Regarding ${c.full_name}. Safety and bullying reports are kept confidential.`} />
    </Modal>
  );
}

export function ProfileScreen({ state, role }: { state: ChildState; role: Role }) {
  return (
    <WithChild state={state}>{(c) => (
      <>
        <ScreenHeader title="Profile" />
        <Panel title={role === "parent" ? "Your child" : "About you"}>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {([["Name", c.full_name], ["Admission number", c.admission_no], ["Class", `${c.class_label}${c.section ? ` ${c.section}` : ""}`], ["Campus", c.campus_name ?? "Not recorded"], ...(role === "parent" ? [["Relationship", c.relationship ?? "Guardian"]] : [])] as Array<[string, string]>).map(([k, v]) => (
              <div key={k}><dt className="text-xs text-[#64748B]">{k}</dt><dd className="font-medium text-[#14283F]">{v}</dd></div>
            ))}
          </dl>
        </Panel>
        {role === "parent" && state.info?.guardian ? (
          <Panel title="Your details" description="Contact details are verified by the school. To change them, send a request to the school office.">
            <p className="text-sm font-medium text-[#14283F]">{state.info.guardian.full_name}</p>
            <p className="mt-3 text-sm text-[#475569]">Choose how the school reaches you in <Link className="font-medium text-[#167C80] underline" href="/portal/parent/preferences">Communication preferences</Link>.</p>
          </Panel>
        ) : null}
        <Panel title="Settings"><p className="text-sm text-[#475569]">{role === "parent" ? "Notification channels and quiet hours" : "Notifications"} are in <Link className="font-medium text-[#167C80] underline" href={role === "parent" ? "/portal/parent/preferences" : "/portal/student"}>{role === "parent" ? "Communication preferences" : "your dashboard"}</Link>.</p></Panel>
      </>
    )}</WithChild>
  );
}
