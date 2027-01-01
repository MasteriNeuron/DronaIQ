"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Printer, RefreshCw, ShieldCheck, UserX } from "lucide-react";
import { api } from "../api";
import type { Campus, Candidates, Pickup, StudentHit } from "../types";
import { Backdrop, Bars, Chip, Glass, StatTile } from "../ui";
import { CampusSelect, StudentPicker, useNow } from "./shared";
import { KIND_LABEL, PICKUP_METHOD_LABEL, STATUS_LABEL, allowedMethods, checkPickupDraft, onCampusFor, pickupNextStep, todayIst, addDays } from "@/lib/modules/reception/ui-logic";
import { Banner, Btn, EmptyNote, Modal, Panel, ScreenHeader, SelectField, TextAreaField, TextField, useAction, useNotice, useResource, when } from "@/components/inventory-procurement/kit";
import { classText } from "@/lib/text/classLabel";

const PICKUP_TONE: Record<string, "amber" | "teal" | "green" | "slate" | "red"> = { pending_approval: "amber", approved: "teal", exited: "green", cancelled: "slate", denied: "red" };

export function PickupScreen({ role }: { role: string }) {
  const [student, setStudent] = useState<StudentHit | null>(null);
  const [person, setPerson] = useState<{ guardianId: string; authorizationId: string; hasApp: boolean; thirdParty: boolean; name: string } | null>(null);
  const [method, setMethod] = useState("otp_verified"); const [reason, setReason] = useState("");
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [handover, setHandover] = useState<Pickup | null>(null);
  const notice = useNotice(); const act = useAction();
  const cands = useResource((s) => (student ? api.candidates(student.id, { signal: s }) : Promise.resolve(null as Candidates | null)), [student?.id]);
  const list = useResource((s) => api.pickups({ day: todayIst() }, { signal: s }), []);
  useEffect(() => { const t = setInterval(list.reload, 30_000); return () => clearInterval(t); }, [list.reload]);
  const choose = (p: NonNullable<typeof person>) => { setPerson(p); setMethod(allowedMethods(p)[0]!); setErrs({}); };
  const open = () => {
    const e = checkPickupDraft({ guardianId: person?.guardianId ?? "", authorizationId: person?.authorizationId ?? "", method, reason }, student?.id ?? ""); setErrs(e);
    if (Object.keys(e).length || !student || !person) return;
    void act.run(async () => {
      const r = await api.requestPickup({ student_id: student.id, ...(person.guardianId ? { guardian_id: person.guardianId } : { authorization_id: person.authorizationId }), reason: reason.trim(), verification_method: method });
      notice.say(r.otp_sent ? "Pickup opened. A code was sent to the guardian's app; ask them for it." : "Pickup opened. Complete the checks, then hand over.");
      setStudent(null); setPerson(null); setReason(""); list.reload();
    });
  };
  const step = (p: Pickup) => {
    const n = pickupNextStep(p, role);
    if (n.action === "approve") return n.allowed ? <><Btn small busy={act.busy} onClick={() => void act.run(async () => { const r = await api.decidePickup(p.id, "approve"); notice.say(r.approved ? "Approved. Hand over when the guardian is at the gate." : "Not approved."); list.reload(); })}>Approve</Btn><Btn small variant="secondary" onClick={() => void act.run(async () => { await api.decidePickup(p.id, "deny"); list.reload(); })}>Decline</Btn></> : <Chip tone="amber">Needs a principal</Chip>;
    if (n.action === "handover") return <Btn small onClick={() => setHandover(p)}>Hand over…</Btn>;
    return null;
  };
  return (
    <Backdrop>
      <ScreenHeader title="Student pickup" description="A student leaves only with a person the school's family records authorise. Names and phone numbers typed at the desk are never enough." />
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}
      <div className="grid gap-5 xl:grid-cols-2">
        <Glass className="p-4 sm:p-5"><h3 className="mb-3 text-base font-semibold text-[#14283F]">1. Start a pickup</h3>
          <div className="space-y-3">
            <StudentPicker value={student} onChange={(s) => { setStudent(s); setPerson(null); }} error={errs.student} />
            {student ? <fieldset><legend className="mb-1 text-sm font-medium text-[#14283F]">Who is collecting?</legend>
              {cands.error ? <Banner tone="error">{cands.error}</Banner> : null}
              <ul className="space-y-2">
                {(cands.data?.guardians ?? []).map((g) => (
                  <li key={g.guardian_id}><button type="button" disabled={!g.authorized} aria-pressed={person?.guardianId === g.guardian_id} onClick={() => choose({ guardianId: g.guardian_id, authorizationId: "", hasApp: g.has_app_account, thirdParty: false, name: g.name })}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80] disabled:cursor-not-allowed disabled:opacity-60 ${person?.guardianId === g.guardian_id ? "border-[#167C80] bg-teal-50" : "border-[#E2E8F0] bg-white enabled:hover:border-[#167C80]"}`}>
                    <span><span className="font-medium text-[#14283F]">{g.name}</span><span className="block text-xs capitalize text-[#64748B]">{g.relationship.replace(/_/g, " ")}{g.authorized && g.phone ? ` · ${g.phone}` : ""}</span></span>
                    {g.authorized ? <Chip tone="green"><ShieldCheck className="h-3 w-3" aria-hidden="true" />May collect</Chip> : <Chip tone="red"><UserX className="h-3 w-3" aria-hidden="true" />Not authorised</Chip>}</button></li>))}
                {(cands.data?.authorizations ?? []).map((a) => (
                  <li key={a.id}><button type="button" disabled={!a.authorized} aria-pressed={person?.authorizationId === a.id} onClick={() => choose({ guardianId: "", authorizationId: a.id, hasApp: false, thirdParty: true, name: a.person_name })}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border p-3 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80] disabled:cursor-not-allowed disabled:opacity-60 ${person?.authorizationId === a.id ? "border-[#167C80] bg-teal-50" : "border-[#E2E8F0] bg-white enabled:hover:border-[#167C80]"}`}>
                    <span><span className="font-medium text-[#14283F]">{a.person_name}</span><span className="block text-xs text-[#64748B]">Named by the family · {a.relationship} · until {a.valid_to}</span></span><Chip tone="sky">Authorised person</Chip></button></li>))}
              </ul>
              {cands.data && cands.data.guardians.length === 0 && cands.data.authorizations.length === 0 ? <EmptyNote>No guardian is on record for this student. Ask the school office to update the family record.</EmptyNote> : null}
              {errs.person ? <p role="alert" className="mt-1 text-xs text-red-700">{errs.person}</p> : null}</fieldset> : null}
            {person ? <>
              <SelectField label="How will they prove who they are?" value={method} onChange={setMethod} options={allowedMethods(person).map((m) => ({ value: m, label: PICKUP_METHOD_LABEL[m]! }))} hint={method === "otp_verified" ? "A one-time code goes to the guardian's own app. You will not see it." : "A principal must approve this method."} />
              <TextAreaField label="Why is the student leaving early?" value={reason} onChange={setReason} error={errs.reason} rows={2} maxLength={500} required />
              <div className="flex justify-end"><Btn busy={act.busy} onClick={open}>Open pickup for {person.name}</Btn></div></> : null}
          </div></Glass>
        <Glass className="p-4 sm:p-5"><Panel title="Today's pickups" action={<Btn small variant="secondary" onClick={list.reload}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Refresh</Btn>}>
          {list.error ? <Banner tone="error">{list.error}</Banner> : null}
          {!list.loading && (list.data?.rows ?? []).length === 0 ? <EmptyNote>No pickups yet today.</EmptyNote> : <ul className="space-y-2">{(list.data?.rows ?? []).map((p) => (
            <li key={p.id} className="rounded-xl border border-[#E2E8F0] bg-white/80 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium text-[#14283F]">{p.student?.name} <span className="font-normal text-[#64748B]">· {classText(p.student?.class_label)}{p.student?.section ? `-${p.student.section}` : ""}</span></span><Chip tone={PICKUP_TONE[p.status] ?? "slate"}>{STATUS_LABEL[p.status] ?? p.status}</Chip></div>
              <p className="mt-0.5 text-xs text-[#64748B]">Collected by {p.person_name}{p.relationship ? ` (${p.relationship.replace(/_/g, " ")})` : ""} · {PICKUP_METHOD_LABEL[p.verification_method]} · {p.pass_no}</p>
              {p.handover ? <p className="mt-1 flex items-center gap-1 text-xs text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Handed over {when(p.handover.released_at)}{p.handover.id_checked ? " · photo ID checked" : ""}</p> : null}
              <div className="mt-2 flex flex-wrap gap-2">{step(p)}{p.status === "pending_approval" || p.status === "approved" ? <Btn small variant="ghost" onClick={() => void act.run(async () => { await api.cancelPickup(p.id); list.reload(); })}>Cancel</Btn> : null}</div></li>))}</ul>}
        </Panel></Glass>
      </div>
      {handover ? <HandoverModal pass={handover} onClose={() => setHandover(null)} onDone={() => { setHandover(null); notice.say("Student handed over. The record is saved."); list.reload(); }} /> : null}
    </Backdrop>
  );
}

function HandoverModal({ pass, onClose, onDone }: { pass: Pickup; onClose: () => void; onDone: () => void }) {
  const [otp, setOtp] = useState(""); const [idc, setIdc] = useState(false);
  const act = useAction();
  const needsCode = pass.verification_method === "otp_verified"; const needsId = pass.verification_method === "guardian_in_person";
  const ok = needsCode ? /^\d{4,8}$/.test(otp) : needsId ? idc : true;
  return (
    <Modal title={`Hand over ${pass.student?.name ?? "the student"}`} description={`To ${pass.person_name}. The school checks again that this person is authorised.`} onClose={onClose} size="sm"
      footer={<><Btn variant="secondary" onClick={onClose}>Back</Btn><Btn busy={act.busy} disabled={!ok} onClick={() => void act.run(async () => { await api.handover(pass.id, { ...(needsCode ? { otp } : {}), id_checked: idc }); onDone(); })}>Release student</Btn></>}>
      {act.error ? <Banner tone="error">{act.error}</Banner> : null}
      {needsCode ? <TextField label="Code from the guardian's phone" value={otp} onChange={(v) => setOtp(v.replace(/\D/g, ""))} inputMode="numeric" maxLength={8} required hint="They read it from their own app. Five wrong tries lock the pickup." /> : null}
      {needsId || !needsCode ? <label className="mt-3 flex items-start gap-2 text-sm text-[#14283F]"><input type="checkbox" checked={idc} onChange={(e) => setIdc(e.target.checked)} className="mt-1 h-4 w-4" />I have looked at their photo ID and it matches {pass.person_name}.</label> : null}
    </Modal>
  );
}

export function EmergencyScreen({ campuses }: { campuses: Campus[] }) {
  const [campus, setCampus] = useState("");
  const r = useResource((s) => api.emergency(campus || null, { signal: s }), [campus]);
  const act = useAction(); const now = useNow(10_000);
  const e = r.data;
  const mark = (id: string, state: "accounted" | "missing" | "clear") => void act.run(async () => { await api.markEmergency(id, state); r.reload(); });
  return (
    <Backdrop>
      <div className="rounded-2xl border border-red-200 bg-red-50/80 p-4 backdrop-blur-md print:border-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="flex items-center gap-2 text-lg font-semibold text-red-800"><AlertTriangle className="h-5 w-5" aria-hidden="true" />Emergency visitor list</h2>
            <p className="text-sm text-red-900/80">Everyone checked in right now, with the phone numbers you need. Opening this list is recorded in the audit trail.{e ? ` Prepared ${when(e.generated_at)}.` : ""}</p></div>
          <div className="flex gap-2 print:hidden"><Btn variant="secondary" small onClick={r.reload}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Refresh</Btn><Btn small onClick={() => window.print()}><Printer className="h-3.5 w-3.5" aria-hidden="true" />Print</Btn></div>
        </div>
      </div>
      <div className="print:hidden"><CampusSelect campuses={campuses} value={campus} onChange={setCampus} /></div>
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}{act.error ? <Banner tone="error">{act.error}</Banner> : null}
      {e ? <section aria-label="Roll call" className="grid grid-cols-2 gap-3 md:grid-cols-4"><StatTile label="On campus" value={e.totals.on_campus} /><StatTile label="Accounted for" value={e.totals.accounted} tone="teal" /><StatTile label="Missing" value={e.totals.missing} tone={e.totals.missing ? "red" : "teal"} /><StatTile label="Not yet checked" value={e.totals.unaccounted} tone={e.totals.unaccounted ? "amber" : "teal"} /></section> : null}
      <Glass className="p-4">
        {e && e.visitors.length === 0 ? <EmptyNote>No visitors are checked in.</EmptyNote> : <ul className="divide-y divide-[#E2E8F0]">{(e?.visitors ?? []).map((v) => (
          <li key={v.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0"><p className="font-medium text-[#14283F]">{v.visitor_name} <span className="text-xs font-normal text-[#64748B]">· {KIND_LABEL[v.visit_kind]}{v.company_name ? ` · ${v.company_name}` : ""}{v.with_student ? " · with a child's guardian visit" : ""}</span></p>
              <p className="text-sm text-[#475569]">Phone <a className="font-medium text-[#167C80] underline print:no-underline" href={`tel:${v.phone}`}>{v.phone}</a>{v.host_name ? ` · host ${v.host_name}${v.host_phone ? ` (${v.host_phone})` : ""}` : ""}{v.badge_no ? ` · badge ${v.badge_no}` : ""} · here {onCampusFor(v.checked_in_at, now)}</p></div>
            <div className="flex items-center gap-2 print:hidden">{v.evacuation_state ? <Chip tone={v.evacuation_state === "accounted" ? "green" : "red"}>{v.evacuation_state === "accounted" ? "Accounted for" : "Missing"}</Chip> : null}
              <Btn small variant="secondary" disabled={act.busy} onClick={() => mark(v.id, "accounted")}>Accounted</Btn><Btn small variant="danger" disabled={act.busy} onClick={() => mark(v.id, "missing")}>Missing</Btn>{v.evacuation_state ? <Btn small variant="ghost" onClick={() => mark(v.id, "clear")}>Clear</Btn> : null}</div>
          </li>))}</ul>}
      </Glass>
      {e && e.pickups_in_progress.length > 0 ? <Glass className="p-4"><h3 className="mb-2 text-sm font-semibold text-[#14283F]">Students being collected</h3><ul className="space-y-1 text-sm">{e.pickups_in_progress.map((p) => <li key={p.id}>{p.student?.name} with {p.person_name} · {STATUS_LABEL[p.status]}</li>)}</ul></Glass> : null}
    </Backdrop>
  );
}

export function RestrictionsScreen({ campuses }: { campuses: Campus[] }) {
  const [status, setStatus] = useState("active");
  const r = useResource((s) => api.restrictions(status, { signal: s }), [status]);
  const notice = useNotice(); const act = useAction();
  const [adding, setAdding] = useState(false); const [lifting, setLifting] = useState<string | null>(null);
  const [f, setF] = useState({ name: "", phone: "", last4: "", level: "restricted", reason: "", campus: "", until: "" });
  const [note, setNote] = useState("");
  const items = r.data?.items ?? [];
  const save = () => void act.run(async () => {
    await api.addRestriction({ person_name: f.name.trim(), ...(f.phone ? { phone: f.phone.trim() } : {}), ...(f.last4 ? { id_proof_last4: f.last4.trim() } : {}), level: f.level, reason: f.reason.trim(), ...(f.campus ? { campus_id: f.campus } : {}), ...(f.until ? { valid_until: f.until } : {}) });
    setAdding(false); setF({ name: "", phone: "", last4: "", level: "restricted", reason: "", campus: "", until: "" }); notice.say("Added. The desk will be stopped or alerted when this person arrives."); r.reload();
  });
  return (
    <Backdrop>
      <ScreenHeader title="Restricted visitors" description="Only principals see this list and the reasons. The desk is simply told a person cannot be admitted, or must wait for a principal." actions={<><SelectField label="Show" value={status} onChange={setStatus} options={[{ value: "active", label: "Active" }, { value: "lifted", label: "Lifted" }]} /><Btn onClick={() => setAdding(true)}>Add a person</Btn></>} />
      {notice.node}{r.error ? <Banner tone="error">{r.error}</Banner> : null}
      <Glass className="p-4">{!r.loading && items.length === 0 ? <EmptyNote>No one is listed.</EmptyNote> : <ul className="space-y-2">{items.map((b) => (
        <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-white/80 p-3 text-sm">
          <div><p className="font-medium text-[#14283F]">{b.person_name} <Chip tone={b.level === "blocked" ? "red" : b.level === "restricted" ? "amber" : "sky"}>{b.level === "blocked" ? "Not admitted" : b.level === "restricted" ? "Principal must approve" : "Watch"}</Chip></p>
            <p className="text-xs text-[#64748B]">{b.phone ?? ""}{b.id_proof_last4 ? ` · ID …${b.id_proof_last4}` : ""}{b.valid_until ? ` · until ${b.valid_until}` : ""}</p><p className="mt-1 text-[#475569]">{b.reason}</p>{b.lift_note ? <p className="text-xs text-[#64748B]">Lifted: {b.lift_note}</p> : null}</div>
          {b.status === "active" ? <Btn small variant="secondary" onClick={() => { setLifting(b.id); setNote(""); }}>Lift</Btn> : <Chip tone="slate">Lifted</Chip>}</li>))}</ul>}</Glass>
      {adding ? <Modal title="Add a restricted person" onClose={() => setAdding(false)} footer={<><Btn variant="secondary" onClick={() => setAdding(false)}>Cancel</Btn><Btn busy={act.busy} disabled={f.name.trim().length < 2 || f.reason.trim().length < 3 || (!f.phone.trim() && !f.last4.trim())} onClick={save}>Save</Btn></>}>
        <div className="space-y-3">{act.error ? <Banner tone="error">{act.error}</Banner> : null}
          <TextField label="Name" value={f.name} onChange={(v) => setF({ ...f, name: v })} required maxLength={160} />
          <div className="grid gap-3 sm:grid-cols-2"><TextField label="Phone" value={f.phone} onChange={(v) => setF({ ...f, phone: v })} type="tel" /><TextField label="Last 4 of an ID" value={f.last4} onChange={(v) => setF({ ...f, last4: v })} maxLength={4} hint="Phone or ID is needed to recognise them" /></div>
          <SelectField label="What happens at the gate" value={f.level} onChange={(v) => setF({ ...f, level: v })} options={[{ value: "blocked", label: "Not admitted" }, { value: "restricted", label: "Held for a principal's approval" }, { value: "watch", label: "Admitted, flagged to the desk" }]} />
          {campuses.length > 1 ? <SelectField label="Applies to" value={f.campus} onChange={(v) => setF({ ...f, campus: v })} options={[{ value: "", label: "Every campus" }, ...campuses.map((c) => ({ value: c.id, label: c.name }))]} /> : null}
          <TextField label="Until (optional)" type="date" value={f.until} onChange={(v) => setF({ ...f, until: v })} />
          <TextAreaField label="Reason (principals only)" value={f.reason} onChange={(v) => setF({ ...f, reason: v })} rows={2} required maxLength={500} /></div></Modal> : null}
      {lifting ? <Modal title="Lift this restriction" onClose={() => setLifting(null)} size="sm" footer={<><Btn variant="secondary" onClick={() => setLifting(null)}>Back</Btn><Btn busy={act.busy} onClick={() => void act.run(async () => { await api.liftRestriction(lifting, note.trim()); setLifting(null); notice.say("Lifted."); r.reload(); })}>Lift</Btn></>}>
        {act.error ? <Banner tone="error">{act.error}</Banner> : null}<TextField label="Note (optional)" value={note} onChange={setNote} maxLength={300} /></Modal> : null}
    </Backdrop>
  );
}

export function AnalyticsScreen({ campuses }: { campuses: Campus[] }) {
  const [from, setFrom] = useState(() => addDays(todayIst(), -29)); const [to, setTo] = useState(todayIst()); const [campus, setCampus] = useState("");
  const r = useResource((s) => api.analytics({ from, to, campus_id: campus }, { signal: s }), [from, to, campus]);
  const a = r.data;
  return (
    <Backdrop>
      <ScreenHeader title="Visitor analytics" description="Counts for the dates you choose, for your campuses only." />
      <Glass className="p-4"><div className="grid gap-3 sm:grid-cols-3"><TextField label="From" type="date" value={from} onChange={setFrom} /><TextField label="To" type="date" value={to} onChange={setTo} /><CampusSelect campuses={campuses} value={campus} onChange={setCampus} /></div></Glass>
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      {a ? <>
        <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
          <StatTile label="Visits" value={a.totals.visits} /><StatTile label="Arrived" value={a.totals.arrived} /><StatTile label="Walk-ins" value={a.totals.walk_ins} /><StatTile label="Appointments" value={a.totals.appointments} />
          <StatTile label="Average stay" value={a.avg_stay_minutes === null ? "–" : `${Math.round(a.avg_stay_minutes)} min`} /><StatTile label="Refused attempts" value={a.refused_attempts} tone={a.refused_attempts ? "amber" : "teal"} hint="Visitors and pickups" />
        </section>
        <div className="grid gap-5 lg:grid-cols-2">
          <Glass className="p-4"><h3 className="mb-2 text-sm font-semibold text-[#14283F]">Visits per day</h3><Bars label="Visits per day" data={a.by_day.map((d) => ({ label: d.day, value: d.count }))} /></Glass>
          <Glass className="p-4"><h3 className="mb-2 text-sm font-semibold text-[#14283F]">Busiest hours (arrivals)</h3><Bars label="Arrivals by hour" color="#0ea5e9" data={a.peak_hours.map((d) => ({ label: `${String(d.hour).padStart(2, "0")}:00`, value: d.count }))} /></Glass>
          <Glass className="p-4"><h3 className="mb-2 text-sm font-semibold text-[#14283F]">By kind of visit</h3><ul className="space-y-1 text-sm">{a.by_kind.map((k) => <li key={k.kind} className="flex justify-between"><span>{KIND_LABEL[k.kind] ?? k.kind}</span><span className="tabular-nums text-[#14283F]">{k.count}</span></li>)}{a.by_kind.length === 0 ? <li className="text-[#64748B]">No visits.</li> : null}</ul></Glass>
          <Glass className="p-4"><h3 className="mb-2 text-sm font-semibold text-[#14283F]">Most visited staff</h3><ul className="space-y-1 text-sm">{a.top_hosts.map((h) => <li key={h.host} className="flex justify-between"><span>{h.host}</span><span className="tabular-nums text-[#14283F]">{h.count}</span></li>)}{a.top_hosts.length === 0 ? <li className="text-[#64748B]">No hosted visits.</li> : null}</ul></Glass>
          <Glass className="p-4 lg:col-span-2"><h3 className="mb-2 text-sm font-semibold text-[#14283F]">Student pickups</h3><div className="grid grid-cols-2 gap-3 md:grid-cols-4"><StatTile label="Opened" value={a.pickups.requested} /><StatTile label="Released" value={a.pickups.released} /><StatTile label="Declined" value={a.pickups.denied} /><StatTile label="Cancelled" value={a.pickups.cancelled} /></div></Glass>
        </div></> : !r.error ? <p className="py-8 text-center text-sm text-[#64748B]">Loading…</p> : null}
    </Backdrop>
  );
}

export function AuditScreen() {
  const [action, setAction] = useState(""); const [page, setPage] = useState(0); const SIZE = 30;
  const r = useResource((s) => api.audit({ action, limit: SIZE, offset: page * SIZE }, { signal: s }), [action, page]);
  const rows = r.data?.rows ?? []; const total = r.data?.total ?? 0; const pages = Math.max(1, Math.ceil(total / SIZE));
  return (
    <Backdrop>
      <ScreenHeader title="Reception audit trail" description="Who did what at the desk. Reasons for restrictions and guardians' phone numbers are never written here." />
      <Glass className="p-4"><TextField label="Filter by action" value={action} onChange={(v) => { setAction(v); setPage(0); }} placeholder="for example pickup, blocked, checked_in" /></Glass>
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      <Glass className="overflow-x-auto p-2"><table className="min-w-full text-sm"><caption className="sr-only">Reception audit trail</caption>
        <thead className="text-left text-xs uppercase text-[#64748B]"><tr><th scope="col" className="px-3 py-2">When</th><th scope="col" className="px-3 py-2">Action</th><th scope="col" className="px-3 py-2">By</th><th scope="col" className="px-3 py-2">Detail</th></tr></thead>
        <tbody className="divide-y divide-[#E2E8F0]">{rows.map((x) => <tr key={x.id}><td className="whitespace-nowrap px-3 py-2 text-[#475569]">{when(x.at)}</td><td className="px-3 py-2 font-medium text-[#14283F]">{x.action.replace(/^reception\./, "").replace(/[._]/g, " ")}</td><td className="px-3 py-2 capitalize">{(x.actor_role ?? "").replace(/_/g, " ")}</td><td className="px-3 py-2 text-xs text-[#64748B]">{Object.entries(x.detail).map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`).join(" · ")}</td></tr>)}</tbody></table>
        {!r.loading && rows.length === 0 ? <EmptyNote>Nothing recorded yet.</EmptyNote> : null}</Glass>
      <nav aria-label="Pages" className="flex items-center justify-between text-sm text-[#64748B]"><span>{total} entries</span><span className="flex items-center gap-2"><Btn small variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Btn><span>Page {page + 1} of {pages}</span><Btn small variant="secondary" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</Btn></span></nav>
    </Backdrop>
  );
}
