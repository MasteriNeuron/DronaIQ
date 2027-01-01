"use client";

import { useEffect, useState } from "react";
import { Printer } from "lucide-react";
import { api } from "../api";
import type { Campus, Host, StudentHit, Visit } from "../types";
import { Chip, QrMark, StatusChip } from "../ui";
import { DOC_KIND_OPTIONS, ID_PROOF_OPTIONS, KIND_LABEL, istClock, istDay, istInstant, todayIst } from "@/lib/modules/reception/ui-logic";
import { Banner, Btn, EmptyNote, Modal, SelectField, TextField, useAction, useResource, when } from "@/components/inventory-procurement/kit";
import { classText } from "@/lib/text/classLabel";

export const useNow = (everyMs = 30_000) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), everyMs); return () => clearInterval(t); }, [everyMs]);
  return now;
};

export function CampusSelect({ campuses, value, onChange, all = true }: { campuses: Campus[]; value: string; onChange: (v: string) => void; all?: boolean }) {
  if (campuses.length < 2) return null;
  return <SelectField label="Campus" value={value} onChange={onChange} options={[...(all ? [{ value: "", label: "All my campuses" }] : []), ...campuses.map((c) => ({ value: c.id, label: c.name }))]} />;
}

/** Search staff by name or department; the person is picked from the list, never typed. */
export function HostPicker({ value, onChange, campusId, error }: { value: string; onChange: (id: string, host: Host | null) => void; campusId: string; error?: string }) {
  const [q, setQ] = useState("");
  const r = useResource((s) => api.hosts(q, campusId || null, { signal: s }), [q, campusId]);
  const items = r.data?.items ?? [];
  return (
    <div className="space-y-2">
      <TextField label="Who are they meeting?" value={q} onChange={setQ} placeholder="Search staff by name or department" error={error} />
      <ul className="max-h-44 space-y-1 overflow-auto" aria-label="Staff">
        {items.map((h) => (
          <li key={h.id}>
            <button type="button" aria-pressed={value === h.id} onClick={() => onChange(value === h.id ? "" : h.id, value === h.id ? null : h)}
              className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#167C80] ${value === h.id ? "border-[#167C80] bg-teal-50" : "border-[#E2E8F0] bg-white hover:border-[#167C80]"}`}>
              <span><span className="font-medium text-[#14283F]">{h.full_name}</span><span className="block text-xs text-[#64748B]">{[h.designation, h.department].filter(Boolean).join(" · ") || "Staff"}</span></span>
              {!h.reachable ? <Chip tone="slate">No app login</Chip> : value === h.id ? <Chip tone="teal">Selected</Chip> : null}
            </button>
          </li>
        ))}
        {!r.loading && items.length === 0 ? <li><EmptyNote>No staff match.</EmptyNote></li> : null}
      </ul>
    </div>
  );
}

export function StudentPicker({ value, onChange, error, label = "Student" }: { value: StudentHit | null; onChange: (s: StudentHit | null) => void; error?: string; label?: string }) {
  const [q, setQ] = useState("");
  const enough = q.trim().length >= 2;
  const r = useResource((s) => (enough ? api.students(q.trim(), { signal: s }) : Promise.resolve({ items: [] as StudentHit[] })), [q, enough]);
  if (value) return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 px-3 py-2">
      <p className="text-sm"><span className="font-semibold text-[#14283F]">{value.full_name}</span><span className="ml-2 text-xs text-[#64748B]">{classText(value.class_label)}{value.section ? `-${value.section}` : ""} · {value.admission_no}</span></p>
      <Btn small variant="secondary" onClick={() => onChange(null)}>Change</Btn>
    </div>
  );
  return (
    <div className="space-y-2">
      <TextField label={label} value={q} onChange={setQ} placeholder="Type at least 2 letters of the name or admission number" error={error} />
      <ul className="max-h-44 space-y-1 overflow-auto" aria-label="Students">
        {(r.data?.items ?? []).map((s) => (
          <li key={s.id}><button type="button" onClick={() => onChange(s)} className="flex w-full items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-left text-sm hover:border-[#167C80] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#167C80]">
            <span className="font-medium text-[#14283F]">{s.full_name}</span><span className="text-xs text-[#64748B]">{classText(s.class_label)}{s.section ? `-${s.section}` : ""} · {s.admission_no}</span></button></li>
        ))}
        {enough && !r.loading && (r.data?.items ?? []).length === 0 ? <li><EmptyNote>No student found at your campus.</EmptyNote></li> : null}
      </ul>
    </div>
  );
}

/** ID check at the desk, then check-in. A restricted visitor is held for a principal instead. */
export function CheckInModal({ visit, onClose, onDone }: { visit: Visit; onClose: () => void; onDone: (msg: string, v: Visit) => void }) {
  const [proof, setProof] = useState(visit.id_proof_type ?? "");
  const [last4, setLast4] = useState("");
  const [badge, setBadge] = useState(visit.badge_no ?? "");
  const [vehicle, setVehicle] = useState(visit.vehicle_no ?? "");
  const act = useAction();
  const go = () => void act.run(async () => {
    const r = await api.checkIn(visit.id, { ...(proof ? { id_proof_type: proof } : {}), ...(last4 ? { id_proof_last4: last4 } : {}), ...(badge ? { badge_no: badge } : {}), ...(vehicle ? { vehicle_no: vehicle } : {}) });
    onDone(r.needs_approval ? `${visit.visitor_name} is held for a principal's approval.` : `${visit.visitor_name} is checked in.`, r.visit);
  });
  return (
    <Modal title={`Check in ${visit.visitor_name}`} description="Look at the visitor's photo ID, then record the type. Never write down the full number." onClose={onClose}
      footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={act.busy} disabled={!proof} onClick={go}>Check in</Btn></>}>
      <div className="space-y-3">
        {act.error ? <Banner tone="error">{act.error}</Banner> : null}
        <SelectField label="ID shown" value={proof} onChange={setProof} options={ID_PROOF_OPTIONS} placeholder="Choose the ID" required />
        <TextField label="Last 4 characters of the ID" value={last4} onChange={setLast4} maxLength={4} hint="Optional. Only the last four are kept." />
        <div className="grid gap-3 sm:grid-cols-2"><TextField label="Badge number" value={badge} onChange={setBadge} maxLength={30} /><TextField label="Vehicle number" value={vehicle} onChange={setVehicle} maxLength={30} /></div>
      </div>
    </Modal>
  );
}

export function VerifyPassModal({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState("");
  const [res, setRes] = useState<{ valid: boolean; status?: string; visitor_name?: string; pass_no?: string } | null>(null);
  const act = useAction();
  const go = () => void act.run(async () => setRes(await api.verifyPass(code.trim())));
  return (
    <Modal title="Verify a visitor pass" description="Type the code printed under the QR on the pass." onClose={onClose} size="sm" footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={act.busy} disabled={code.trim().length < 4} onClick={go}>Check pass</Btn></>}>
      <div className="space-y-3">
        {act.error ? <Banner tone="error">{act.error}</Banner> : null}
        <TextField label="Pass code" value={code} onChange={(v) => { setCode(v.toUpperCase()); setRes(null); }} maxLength={16} />
        {res ? <div role="status" className={`rounded-xl border p-3 text-sm ${res.valid ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-red-200 bg-red-50 text-red-800"}`}>
          {res.valid ? <><strong>{res.visitor_name}</strong> is on campus with a valid pass ({res.pass_no}).</> : res.visitor_name ? <><strong>{res.visitor_name}</strong>: this pass is not valid ({(res.status ?? "").replace(/_/g, " ")}).</> : "No pass with that code at your campus."}</div> : null}
      </div>
    </Modal>
  );
}

const reasonish = (s: string) => s.trim().length >= 3;
function ReasonModal({ title, label, cta, onClose, onSubmit }: { title: string; label: string; cta: string; onClose: () => void; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState("");
  const act = useAction();
  return (
    <Modal title={title} onClose={onClose} size="sm" footer={<><Btn variant="secondary" onClick={onClose}>Back</Btn><Btn variant="danger" busy={act.busy} disabled={!reasonish(reason)} onClick={() => void act.run(async () => { await onSubmit(reason.trim()); })}>{cta}</Btn></>}>
      {act.error ? <Banner tone="error">{act.error}</Banner> : null}
      <TextField label={label} value={reason} onChange={setReason} maxLength={300} required />
    </Modal>
  );
}
export const CancelModal = ({ visit, onClose, onDone }: { visit: Visit; onClose: () => void; onDone: () => void }) =>
  <ReasonModal title={`Cancel ${visit.visitor_name}'s visit`} label="Why is it cancelled?" cta="Cancel the visit" onClose={onClose} onSubmit={async (r) => { await api.cancel(visit.id, r); onDone(); }} />;
export const DenyModal = ({ visit, onClose, onDone }: { visit: Visit; onClose: () => void; onDone: () => void }) =>
  <ReasonModal title={`Decline ${visit.visitor_name}`} label="Reason shown to the desk" cta="Decline visitor" onClose={onClose} onSubmit={async (r) => { await api.decide(visit.id, "deny", r); onDone(); }} />;

export function RescheduleModal({ visit, onClose, onDone }: { visit: Visit; onClose: () => void; onDone: () => void }) {
  const [date, setDate] = useState(visit.expected_start ? istDay(visit.expected_start) : todayIst());
  const [time, setTime] = useState(visit.expected_start ? istClock(visit.expected_start) : "");
  const act = useAction();
  return (
    <Modal title={`Move ${visit.visitor_name}'s appointment`} onClose={onClose} size="sm" footer={<><Btn variant="secondary" onClick={onClose}>Back</Btn><Btn busy={act.busy} disabled={!date || !time} onClick={() => void act.run(async () => { await api.reschedule(visit.id, istInstant(date, time), istInstant(date, time, 30)); onDone(); })}>Move</Btn></>}>
      {act.error ? <Banner tone="error">{act.error}</Banner> : null}
      <div className="grid gap-3 sm:grid-cols-2"><TextField label="Date" type="date" value={date} onChange={setDate} required /><TextField label="Time (IST)" type="time" value={time} onChange={setTime} required /></div>
      <p className="mt-2 text-xs text-[#64748B]">The host is told, and the move is refused if they already have a visitor at that time.</p>
    </Modal>
  );
}

/** Everything about one visit: the people, the trail, attached documents, and the actions that fit its status. */
export function VisitDrawer({ id, role, onClose, onChanged }: { id: string; role: string; onClose: () => void; onChanged: () => void }) {
  const r = useResource((s) => api.visit(id, { signal: s }), [id]);
  const [sub, setSub] = useState<"" | "checkin" | "cancel" | "move" | "deny">("");
  const [msg, setMsg] = useState("");
  const [pass, setPass] = useState(false);
  const act = useAction();
  const d = r.data; const v = d?.visit;
  const principal = role === "principal" || role === "super_admin";
  const done = (m: string) => { setSub(""); setMsg(m); r.reload(); onChanged(); };
  return (
    <>
      <Modal title={v ? v.visitor_name : "Visit"} description={v ? `${KIND_LABEL[v.visit_kind] ?? v.visit_kind} · ${v.pass_no}` : undefined} onClose={onClose} size="lg"
        footer={v ? <>
          {v.status === "checked_in" ? <Btn busy={act.busy} onClick={() => void act.run(async () => { await api.checkOut(v.id); done("Checked out."); })}>Check out</Btn> : null}
          {v.status === "expected" ? <Btn onClick={() => setSub("checkin")}>Check in</Btn> : null}
          {v.status === "pending_host_approval" && (!v.requires_principal || principal) ? <><Btn busy={act.busy} onClick={() => void act.run(async () => { await api.decide(v.id, "approve"); done("Approved."); })}>Approve</Btn><Btn variant="secondary" onClick={() => setSub("deny")}>Decline</Btn></> : null}
          {v.status === "expected" ? <Btn variant="secondary" onClick={() => setSub("move")}>Move</Btn> : null}
          {v.status === "checked_in" || v.status === "expected" ? <Btn variant="secondary" onClick={() => setPass(true)}><Printer className="h-3.5 w-3.5" aria-hidden="true" />Pass</Btn> : null}
          {v.status === "expected" || v.status === "pending_host_approval" ? <Btn variant="ghost" onClick={() => setSub("cancel")}>Cancel visit</Btn> : null}
          <Btn variant="secondary" onClick={onClose}>Close</Btn></> : undefined}>
        {r.error && !d ? <Banner tone="error">{r.error}</Banner> : !d || !v ? <p className="py-8 text-center text-sm text-[#64748B]">Loading…</p> : (
          <div className="space-y-4">
            {msg ? <Banner tone="success" onClose={() => setMsg("")}>{msg}</Banner> : null}
            {act.error ? <Banner tone="error">{act.error}</Banner> : null}
            <div className="flex flex-wrap items-center gap-2"><StatusChip status={v.status} />{v.restricted ? <Chip tone="amber">Flagged</Chip> : null}{v.requires_principal ? <Chip tone="amber">Needs a principal</Chip> : null}{v.campus_name ? <Chip tone="slate">{v.campus_name}</Chip> : null}</div>
            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              {([["Phone", v.phone], ["Meeting", v.host_name], ["Purpose", v.purpose], ["Company", v.company_name], ["Delivering", v.item_description], ["Area allowed", v.access_zone], ["Vehicle", v.vehicle_no], ["Badge", v.badge_no],
                ["Expected", v.expected_start ? when(v.expected_start) : null], ["Valid until", v.valid_until], ["Checked in", v.checked_in_at ? when(v.checked_in_at) : null], ["Left", v.checked_out_at ? when(v.checked_out_at) : null],
                ["Reason given", v.denial_reason ?? v.cancel_reason]] as [string, string | null][]).filter(([, x]) => x).map(([k, x]) => <div key={k}><dt className="text-xs uppercase tracking-wide text-[#64748B]">{k}</dt><dd className="text-[#14283F]">{x}</dd></div>)}
            </dl>
            {v.student ? <div className="rounded-xl border border-teal-200 bg-teal-50/60 p-3 text-sm"><p className="text-xs uppercase tracking-wide text-[#64748B]">Visiting about</p><p className="font-medium text-[#14283F]">{v.student.name} <span className="font-normal text-[#64748B]">· {classText(v.student.class_label)}{v.student.section ? `-${v.student.section}` : ""}</span></p><p className="mt-1 text-xs text-[#64748B]">The guardian&apos;s link to this child was verified from the school&apos;s family records.</p></div> : null}
            <DocumentsBlock visitId={v.id} docs={d.documents} onChanged={() => { r.reload(); onChanged(); }} />
            <div><h3 className="text-sm font-semibold text-[#14283F]">History</h3>
              <ol className="mt-2 space-y-1 border-l-2 border-[#E2E8F0] pl-3 text-sm">{d.timeline.map((t, i) => <li key={`${t.at}-${i}`}><span className="text-[#14283F]">{t.action.replace(/^reception\.visit\./, "").replace(/_/g, " ")}</span><span className="ml-2 text-xs text-[#64748B]">{when(t.at)}{t.actor_role ? ` · ${t.actor_role.replace(/_/g, " ")}` : ""}</span></li>)}</ol></div>
          </div>
        )}
      </Modal>
      {sub === "checkin" && v ? <CheckInModal visit={v} onClose={() => setSub("")} onDone={(m) => done(m)} /> : null}
      {sub === "cancel" && v ? <CancelModal visit={v} onClose={() => setSub("")} onDone={() => done("Cancelled.")} /> : null}
      {sub === "deny" && v ? <DenyModal visit={v} onClose={() => setSub("")} onDone={() => done("Declined.")} /> : null}
      {sub === "move" && v ? <RescheduleModal visit={v} onClose={() => setSub("")} onDone={() => done("Moved.")} /> : null}
      {pass && v ? <PassModal visitId={v.id} onClose={() => setPass(false)} /> : null}
    </>
  );
}

function DocumentsBlock({ visitId, docs, onChanged }: { visitId: string; docs: { id: string; doc_kind: string; label: string; created_at: string }[]; onChanged: () => void }) {
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [doc, setDoc] = useState("");
  const [kind, setKind] = useState("other");
  const [label, setLabel] = useState("");
  const list = useResource((s) => (adding ? api.documents(q, { signal: s }) : Promise.resolve({ items: [] as { id: string; title: string; category: string }[] })), [adding, q]);
  const act = useAction();
  return (
    <div>
      <div className="flex items-center justify-between"><h3 className="text-sm font-semibold text-[#14283F]">Documents</h3><Btn small variant="secondary" onClick={() => setAdding((a) => !a)}>{adding ? "Close" : "Attach from vault"}</Btn></div>
      {docs.length === 0 && !adding ? <p className="mt-1 text-sm text-[#64748B]">Nothing attached. IDs, permits and challans live in the document vault; attach them here by reference.</p> : null}
      <ul className="mt-2 space-y-1">{docs.map((x) => <li key={x.id} className="flex items-center justify-between rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-sm"><span>{x.label} <span className="text-xs text-[#64748B]">· {DOC_KIND_OPTIONS.find((o) => o.value === x.doc_kind)?.label}</span></span>
        <Btn small variant="ghost" onClick={() => void act.run(async () => { await api.removeDocument(x.id); onChanged(); })}>Remove</Btn></li>)}</ul>
      {adding ? (
        <div className="mt-3 space-y-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
          {act.error ? <Banner tone="error">{act.error}</Banner> : null}
          <TextField label="Find a document" value={q} onChange={setQ} placeholder="Search by title" />
          <SelectField label="Document" value={doc} onChange={(v) => { setDoc(v); const t = list.data?.items.find((i) => i.id === v)?.title; if (t && !label) setLabel(t); }} options={(list.data?.items ?? []).map((i) => ({ value: i.id, label: `${i.title} (${i.category})` }))} placeholder="Choose" />
          <div className="grid gap-2 sm:grid-cols-2"><SelectField label="What it is" value={kind} onChange={setKind} options={DOC_KIND_OPTIONS} /><TextField label="Label" value={label} onChange={setLabel} maxLength={160} /></div>
          <Btn busy={act.busy} disabled={!doc || !label.trim()} onClick={() => void act.run(async () => { await api.linkDocument(visitId, { document_id: doc, doc_kind: kind, label: label.trim() }); setDoc(""); setLabel(""); setAdding(false); onChanged(); })}>Attach</Btn>
        </div>
      ) : null}
    </div>
  );
}

/** The pass on screen, with a link to the print page. */
export function PassModal({ visitId, onClose }: { visitId: string; onClose: () => void }) {
  const r = useResource((s) => api.pass(visitId, { signal: s }), [visitId]);
  const p = r.data?.pass;
  return (
    <Modal title="Visitor pass" onClose={onClose} size="sm" footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn>{p ? <a href={`/portal/print/visitor-pass/${visitId}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-[#167C80] px-3 py-2 text-sm font-medium text-white hover:bg-[#126669] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80]"><Printer className="h-4 w-4" aria-hidden="true" />Print badge</a> : null}</>}>
      {r.error && !p ? <Banner tone="error">{r.error}</Banner> : !p || !r.data ? <p className="py-6 text-center text-sm text-[#64748B]">Loading…</p> : (
        <div className="mx-auto w-full max-w-xs rounded-2xl border border-[#E2E8F0] bg-white p-4 text-center shadow-xs">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#167C80]">Visitor</p>
          <p className="mt-1 text-xl font-semibold text-[#14283F]">{p.visitor_name}</p>
          <p className="text-xs text-[#64748B]">{KIND_LABEL[p.visit_kind] ?? p.visit_kind}{p.host_name ? ` · meeting ${p.host_name}` : ""}</p>
          <div className="mx-auto my-3 h-32 w-32"><QrMark data={r.data.qr_payload} label={`QR for pass ${p.pass_no}`} /></div>
          <p className="font-mono text-sm font-semibold tracking-wider text-[#14283F]">{p.pass_code}</p>
          <p className="text-xs text-[#64748B]">{p.pass_no}{p.badge_no ? ` · Badge ${p.badge_no}` : ""}</p>
        </div>
      )}
    </Modal>
  );
}
