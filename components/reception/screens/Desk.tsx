"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CalendarPlus, LogOut, QrCode, RefreshCw, ShieldAlert, UserPlus } from "lucide-react";
import { api } from "../api";
import type { Campus, StudentHit, Visit } from "../types";
import { Backdrop, Chip, Glass, StatTile, VisitCard } from "../ui";
import { CampusSelect, CancelModal, CheckInModal, DenyModal, HostPicker, PassModal, StudentPicker, VerifyPassModal, VisitDrawer, useNow } from "./shared";
import { KIND_LABEL, KIND_OPTIONS, NEEDS_APPOINTMENT, STATUS_LABEL, addDays, checkVisitDraft, emptyDraft, groupByDay, istClock, todayIst, visitBody, weekDays, type VisitDraft } from "@/lib/modules/reception/ui-logic";
import { Banner, Btn, EmptyNote, Panel, ScreenHeader, SearchBox, SelectField, TextAreaField, TextField, useAction, useNotice, useResource, when } from "@/components/inventory-procurement/kit";

const PANEL_LIST = "space-y-2";

export function DashboardScreen({ role }: { role: string }) {
  const [campus, setCampus] = useState("");
  const r = useResource((s) => api.dashboard(campus || null, { signal: s }), [campus]);
  const now = useNow();
  const notice = useNotice();
  const [open, setOpen] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState<Visit | null>(null);
  const [pass, setPass] = useState<string | null>(null);
  const [verify, setVerify] = useState(false);
  const act = useAction();
  const reload = r.reload;
  useEffect(() => { const t = setInterval(reload, 30_000); return () => clearInterval(t); }, [reload]);
  const d = r.data;
  const out = (v: Visit) => void act.run(async () => { await api.checkOut(v.id); notice.say(`${v.visitor_name} checked out.`); reload(); });
  return (
    <Backdrop>
      <ScreenHeader title="Reception desk" description={d ? `Live for ${new Date(`${d.today}T00:00:00`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}. Updates every 30 seconds.` : "Loading the desk…"}
        actions={<>
          <Btn variant="secondary" small onClick={reload}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Refresh</Btn>
          <Btn variant="secondary" small onClick={() => setVerify(true)}><QrCode className="h-3.5 w-3.5" aria-hidden="true" />Verify pass</Btn>
          <Link href="/portal/reception/appointments" className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-medium text-[#14283F] hover:border-[#167C80] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80]"><CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />Appointments</Link>
          <Link href="/portal/reception/register" className="inline-flex items-center gap-1.5 rounded-lg bg-[#167C80] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#126669] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80]"><UserPlus className="h-3.5 w-3.5" aria-hidden="true" />Register visitor</Link></>} />
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}
      {r.error && !d ? <Banner tone="error">{r.error} <button type="button" className="underline" onClick={reload}>Try again</button></Banner> : null}
      {d ? <CampusSelect campuses={d.campuses} value={campus} onChange={setCampus} /> : null}
      <section aria-label="Today at a glance" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="On campus" value={d?.counts.on_campus ?? "–"} />
        <StatTile label="Expected today" value={d?.counts.expected_today ?? "–"} tone="teal" />
        <StatTile label="Awaiting approval" value={d?.counts.pending_approvals ?? "–"} tone={d && d.counts.pending_approvals > 0 ? "amber" : "teal"} />
        <StatTile label="Over 4 hours" value={d?.counts.overstay ?? "–"} tone={d && d.counts.overstay > 0 ? "red" : "teal"} hint="Still on campus" />
        <StatTile label="Flagged visitors" value={d?.counts.restricted_open ?? "–"} tone={d && d.counts.restricted_open > 0 ? "amber" : "teal"} />
        <StatTile label="Pickups open" value={d?.counts.pickups_open ?? "–"} hint={d ? `${d.counts.pickups_released_today} released today` : undefined} />
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
        <Glass><Panel title="On campus now" description="Check people out as they leave, so the emergency list stays true.">
          {d && d.on_campus.length === 0 ? <EmptyNote>Nobody is checked in.</EmptyNote> : <ul className={PANEL_LIST}>{(d?.on_campus ?? []).map((v) => (
            <VisitCard key={v.id} v={v} nowMs={now} onOpen={() => setOpen(v.id)} actions={<><Btn small variant="secondary" onClick={() => setPass(v.id)}>Pass</Btn><Btn small busy={act.busy} onClick={() => out(v)}><LogOut className="h-3.5 w-3.5" aria-hidden="true" />Check out</Btn></>} />))}</ul>}
        </Panel></Glass>
        <Glass><Panel title="Expected today" description="Appointments, contractors and deliveries booked ahead.">
          {d && d.expected.length === 0 ? <EmptyNote>No one else is expected.</EmptyNote> : <ul className={PANEL_LIST}>{(d?.expected ?? []).map((v) => (
            <VisitCard key={v.id} v={v} nowMs={now} onOpen={() => setOpen(v.id)} actions={<Btn small onClick={() => setCheckIn(v)}>Check in</Btn>} />))}</ul>}
        </Panel></Glass>
        <Glass><Panel title="Waiting for approval" action={<Link href="/portal/reception/approvals" className="text-sm font-medium text-[#167C80] hover:underline">Open queue</Link>}>
          {d && d.pending.length === 0 ? <EmptyNote>Nothing is waiting.</EmptyNote> : <ul className={PANEL_LIST}>{(d?.pending ?? []).map((v) => <VisitCard key={v.id} v={v} nowMs={now} onOpen={() => setOpen(v.id)} />)}</ul>}
        </Panel></Glass>
        <Glass><Panel title="Student pickups in progress" action={<Link href="/portal/reception/pickup" className="text-sm font-medium text-[#167C80] hover:underline">Open pickups</Link>}>
          {d && d.pickups.length === 0 ? <EmptyNote>No early pickups right now.</EmptyNote> : <ul className={PANEL_LIST}>{(d?.pickups ?? []).map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-white/80 p-3 text-sm"><span><span className="font-medium text-[#14283F]">{p.student?.name}</span><span className="block text-xs text-[#64748B]">Collected by {p.person_name} · {p.pass_no}</span></span><Chip tone={p.status === "approved" ? "teal" : "amber"}>{STATUS_LABEL[p.status] ?? p.status}</Chip></li>))}</ul>}
        </Panel></Glass>
      </div>
      {role === "admin_staff" || role === "principal" || role === "super_admin" ? <p className="flex items-center gap-2 text-xs text-[#64748B]"><ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />In an emergency open the <Link href="/portal/reception/emergency" className="font-medium text-[#167C80] underline">emergency list</Link>. Opening it is recorded.</p> : null}
      {open ? <VisitDrawer id={open} role={role} onClose={() => setOpen(null)} onChanged={reload} /> : null}
      {checkIn ? <CheckInModal visit={checkIn} onClose={() => setCheckIn(null)} onDone={(m) => { setCheckIn(null); notice.say(m); reload(); }} /> : null}
      {pass ? <PassModal visitId={pass} onClose={() => setPass(null)} /> : null}
      {verify ? <VerifyPassModal onClose={() => setVerify(false)} /> : null}
    </Backdrop>
  );
}

export function RegisterScreen({ campuses, initialKind }: { campuses: Campus[]; initialKind?: string }) {
  const today = todayIst();
  const [d, setD] = useState<VisitDraft>(() => ({ ...emptyDraft(today, campuses.length === 1 ? campuses[0]!.id : ""), kind: KIND_OPTIONS.some((k) => k.value === initialKind) ? initialKind! : "walk_in" }));
  const [student, setStudent] = useState<StudentHit | null>(null);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [made, setMade] = useState<Visit | null>(null);
  const [pass, setPass] = useState(false);
  const [checkIn, setCheckIn] = useState(false);
  const act = useAction();
  const set = <K extends keyof VisitDraft>(k: K, v: VisitDraft[K]) => setD((x) => ({ ...x, [k]: v }));
  const guardians = useResource((s) => (student ? api.candidates(student.id, { signal: s }) : Promise.resolve(null)), [student?.id]);
  const scheduled = d.kind !== "walk_in" && d.kind !== "guardian" && d.kind !== "delivery";
  const submit = () => {
    const e = checkVisitDraft(d, campuses.length > 1); setErrs(e);
    if (Object.keys(e).length) return;
    void act.run(async () => { setMade(await api.createVisit(visitBody(d))); });
  };
  if (made) return (
    <Backdrop><Glass className="mx-auto max-w-xl p-6 text-center">
      <p className="text-xs font-semibold uppercase tracking-widest text-[#167C80]">Registered</p>
      <h2 className="mt-1 text-2xl font-semibold text-[#14283F]">{made.visitor_name}</h2>
      <p className="mt-1 text-sm text-[#64748B]">{KIND_LABEL[made.visit_kind]} · <span className="font-mono">{made.pass_no}</span></p>
      <div className="mt-3 flex justify-center"><Chip tone={made.status === "expected" ? "sky" : "amber"}>{STATUS_LABEL[made.status] ?? made.status}</Chip></div>
      <p className="mx-auto mt-3 max-w-sm text-sm text-[#475569]">{made.status === "pending_host_approval" ? (made.requires_principal ? "A principal has been asked to decide. The visitor waits at reception." : "The host has been told. The visitor waits at reception until they approve.") : made.expected_start ? `Booked for ${when(made.expected_start)}. The host has been told.` : "Ready to check in."}</p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        {made.status === "expected" && !made.expected_start ? <Btn onClick={() => setCheckIn(true)}>Check in now</Btn> : null}
        {made.status === "expected" ? <Btn variant="secondary" onClick={() => setPass(true)}>View pass</Btn> : null}
        {made.status === "pending_host_approval" ? <Link href="/portal/reception/approvals" className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm font-medium text-[#14283F] hover:border-[#167C80]">Open approvals</Link> : null}
        <Btn variant="secondary" onClick={() => { setMade(null); setD(emptyDraft(today, d.campusId)); setStudent(null); }}>Register another</Btn>
      </div>
      {checkIn ? <CheckInModal visit={made} onClose={() => setCheckIn(false)} onDone={(m, v) => { setCheckIn(false); setMade(v); void m; }} /> : null}
      {pass ? <PassModal visitId={made.id} onClose={() => setPass(false)} /> : null}
    </Glass></Backdrop>
  );
  return (
    <Backdrop>
      <ScreenHeader title="Register a visitor" description="Walk-ins wait for the host. Anything booked ahead is checked in on arrival." />
      <Glass className="p-4 sm:p-6"><form onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate className="space-y-5">
        {act.error ? <Banner tone="error">{act.error}</Banner> : null}
        <fieldset><legend className="mb-2 text-sm font-medium text-[#14283F]">Kind of visit</legend>
          <div role="radiogroup" aria-label="Kind of visit" className="flex flex-wrap gap-2">{KIND_OPTIONS.map((k) => (
            <button key={k.value} type="button" role="radio" aria-checked={d.kind === k.value} onClick={() => { set("kind", k.value); setErrs({}); }}
              className={`rounded-full border px-3 py-1.5 text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80] ${d.kind === k.value ? "border-[#167C80] bg-teal-50 font-medium text-[#0f6b6f]" : "border-[#E2E8F0] bg-white text-[#475569] hover:border-[#167C80]"}`}>{k.label}</button>))}</div>
        </fieldset>
        {d.kind === "guardian" ? (
          <div className="space-y-3">
            <StudentPicker value={student} onChange={(s) => { setStudent(s); set("studentId", s?.id ?? ""); set("guardianId", ""); if (s?.campus_id) set("campusId", s.campus_id); }} error={errs.studentId} label="Which child are they visiting about?" />
            {student ? <fieldset><legend className="mb-1 text-sm font-medium text-[#14283F]">Which guardian is here?</legend>
              {guardians.error ? <Banner tone="error">{guardians.error}</Banner> : null}
              <div className="grid gap-2 sm:grid-cols-2">{(guardians.data?.guardians ?? []).map((g) => (
                <button key={g.guardian_id} type="button" aria-pressed={d.guardianId === g.guardian_id} onClick={() => set("guardianId", g.guardian_id)}
                  className={`rounded-xl border p-3 text-left text-sm transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80] ${d.guardianId === g.guardian_id ? "border-[#167C80] bg-teal-50" : "border-[#E2E8F0] bg-white hover:border-[#167C80]"}`}>
                  <span className="font-medium text-[#14283F]">{g.name}</span><span className="block text-xs capitalize text-[#64748B]">{g.relationship.replace(/_/g, " ")}</span></button>))}</div>
              {errs.guardianId ? <p role="alert" className="mt-1 text-xs text-red-700">{errs.guardianId}</p> : null}
              <p className="mt-2 text-xs text-[#64748B]">Name and phone come from the family record. The school checks the guardian really belongs to this child when you register.</p></fieldset> : null}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <TextField label="Visitor name" value={d.name} onChange={(v) => set("name", v)} error={errs.name} required maxLength={160} />
            <TextField label="Phone" value={d.phone} onChange={(v) => set("phone", v)} error={errs.phone} required type="tel" maxLength={20} />
          </div>
        )}
        <TextAreaField label="Purpose of the visit" value={d.purpose} onChange={(v) => set("purpose", v)} error={errs.purpose} required rows={2} maxLength={500} />
        {d.kind !== "guardian" && campuses.length > 1 ? <SelectField label="Campus" value={d.campusId} onChange={(v) => set("campusId", v)} options={campuses.map((c) => ({ value: c.id, label: c.name }))} placeholder="Choose the campus" error={errs.campusId} required /> : null}
        {d.kind !== "delivery" ? <HostPicker value={d.hostId} onChange={(id) => set("hostId", id)} campusId={d.campusId} error={errs.hostId} /> : null}
        {(scheduled || d.kind === "delivery") ? <div className="grid gap-3 sm:grid-cols-2">
          <TextField label="Company" value={d.company} onChange={(v) => set("company", v)} maxLength={160} />
          {d.kind === "delivery" ? <TextField label="What is being delivered" value={d.items} onChange={(v) => set("items", v)} maxLength={300} /> : <TextField label="Area they may enter" value={d.zone} onChange={(v) => set("zone", v)} maxLength={80} hint="For example: Science lab, ground floor" />}
        </div> : null}
        {(NEEDS_APPOINTMENT.has(d.kind) || d.kind === "contractor" || d.kind === "vendor") ? (
          <div className="grid gap-3 sm:grid-cols-4">
            <TextField label="Date" type="date" value={d.date} onChange={(v) => set("date", v)} error={errs.date} required={NEEDS_APPOINTMENT.has(d.kind)} />
            <TextField label="Time (IST)" type="time" value={d.startTime} onChange={(v) => set("startTime", v)} error={errs.startTime} required={NEEDS_APPOINTMENT.has(d.kind)} />
            <TextField label="Minutes" value={d.durationMin} onChange={(v) => set("durationMin", v)} inputMode="numeric" error={errs.durationMin} maxLength={3} />
            {d.kind === "contractor" || d.kind === "vendor" ? <TextField label="Valid until" type="date" value={d.validUntil} onChange={(v) => set("validUntil", v)} error={errs.validUntil} hint="For work over several days" /> : null}
          </div>) : null}
        <TextField label="Vehicle number" value={d.vehicle} onChange={(v) => set("vehicle", v)} maxLength={30} />
        <div className="flex justify-end"><Btn type="submit" busy={act.busy}>{d.startTime ? "Book visit" : d.kind === "walk_in" ? "Register walk-in" : "Register"}</Btn></div>
      </form></Glass>
    </Backdrop>
  );
}

export function VisitorsScreen({ role, campuses }: { role: string; campuses: Campus[] }) {
  const [q, setQ] = useState(""); const [status, setStatus] = useState(""); const [kind, setKind] = useState(""); const [campus, setCampus] = useState("");
  const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [page, setPage] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const now = useNow();
  const SIZE = 20;
  const [dq, setDq] = useState("");
  useEffect(() => { const t = setTimeout(() => { setDq(q); setPage(0); }, 300); return () => clearTimeout(t); }, [q]);
  const r = useResource((s) => api.visits({ q: dq, status, visit_kind: kind, campus_id: campus, from, to, limit: SIZE, offset: page * SIZE }, { signal: s }), [dq, status, kind, campus, from, to, page]);
  const rows = r.data?.rows ?? []; const total = r.data?.total ?? 0; const pages = Math.max(1, Math.ceil(total / SIZE));
  return (
    <Backdrop>
      <ScreenHeader title="Visitor history" description="Search by name, phone, company or pass number. Phones are masked here; open a visit to see more." />
      <Glass className="p-4"><div className="grid gap-3 md:grid-cols-3 xl:grid-cols-6">
        <div className="md:col-span-3 xl:col-span-2"><SearchBox value={q} onChange={setQ} placeholder="Name, phone, company or pass" /></div>
        <SelectField label="Status" value={status} onChange={(v) => { setStatus(v); setPage(0); }} options={[{ value: "", label: "Any status" }, ...Object.entries(STATUS_LABEL).filter(([k]) => ["expected", "pending_host_approval", "checked_in", "checked_out", "denied", "cancelled"].includes(k)).map(([value, label]) => ({ value, label }))]} />
        <SelectField label="Kind" value={kind} onChange={(v) => { setKind(v); setPage(0); }} options={[{ value: "", label: "Any kind" }, ...KIND_OPTIONS]} />
        <TextField label="From" type="date" value={from} onChange={(v) => { setFrom(v); setPage(0); }} /><TextField label="To" type="date" value={to} onChange={(v) => { setTo(v); setPage(0); }} />
        <CampusSelect campuses={campuses} value={campus} onChange={(v) => { setCampus(v); setPage(0); }} />
      </div></Glass>
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      <Glass className="p-4">
        {!r.loading && rows.length === 0 ? <EmptyNote>No visits match.</EmptyNote> : <ul className={PANEL_LIST} aria-busy={r.loading}>{rows.map((v) => <VisitCard key={v.id} v={v} nowMs={now} onOpen={() => setOpen(v.id)} actions={<span className="text-xs text-[#64748B]">{v.phone}</span>} />)}</ul>}
        <nav aria-label="Pages" className="mt-4 flex items-center justify-between text-sm text-[#64748B]"><span>{total} visit{total === 1 ? "" : "s"}</span>
          <span className="flex items-center gap-2"><Btn small variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Previous</Btn><span>Page {page + 1} of {pages}</span><Btn small variant="secondary" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Next</Btn></span></nav>
      </Glass>
      {open ? <VisitDrawer id={open} role={role} onClose={() => setOpen(null)} onChanged={r.reload} /> : null}
    </Backdrop>
  );
}

export function AppointmentsScreen({ role, campuses }: { role: string; campuses: Campus[] }) {
  const [anchor, setAnchor] = useState(todayIst()); const [campus, setCampus] = useState("");
  const days = weekDays(anchor);
  const [open, setOpen] = useState<string | null>(null);
  const r = useResource((s) => api.visits({ from: days[0], to: days[6], campus_id: campus, limit: 200 }, { signal: s }), [days[0], campus]);
  const rows = (r.data?.rows ?? []).filter((v) => v.status !== "cancelled" && v.expected_start);
  const by = groupByDay(rows.map((v) => ({ ...v, expected_start: v.expected_start, expected_end: v.expected_end })), days);
  const today = todayIst();
  return (
    <Backdrop>
      <ScreenHeader title="Appointments" description="Everything booked this week. Open one to move or cancel it." actions={<>
        <Btn small variant="secondary" onClick={() => setAnchor(addDays(days[0]!, -7))}>Previous week</Btn><Btn small variant="secondary" onClick={() => setAnchor(todayIst())}>This week</Btn><Btn small variant="secondary" onClick={() => setAnchor(addDays(days[0]!, 7))}>Next week</Btn>
        <Link href="/portal/reception/register?kind=appointment" className="inline-flex items-center gap-1.5 rounded-lg bg-[#167C80] px-3 py-1.5 text-xs font-medium text-white hover:bg-[#126669] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#167C80]"><CalendarPlus className="h-3.5 w-3.5" aria-hidden="true" />New appointment</Link></>} />
      <CampusSelect campuses={campuses} value={campus} onChange={setCampus} />
      {r.error ? <Banner tone="error">{r.error}</Banner> : null}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7" role="list" aria-label="Week">
        {days.map((day) => (
          <Glass key={day} className={`p-3 ${day === today ? "ring-2 ring-[#167C80]" : ""}`}>
            <div role="listitem"><h3 className="text-sm font-semibold text-[#14283F]">{new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}{day === today ? <span className="ml-2 text-xs font-normal text-[#167C80]">Today</span> : null}</h3>
              <ul className="mt-2 space-y-2">{(by[day] ?? []).map((v) => (
                <li key={v.id}><button type="button" onClick={() => setOpen(v.id)} className="w-full rounded-lg border border-[#E2E8F0] bg-white p-2 text-left text-xs transition hover:border-[#167C80] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#167C80]">
                  <span className="font-mono text-[#167C80]">{istClock(v.expected_start!)}</span> <span className="font-medium text-[#14283F]">{v.visitor_name}</span><span className="block text-[#64748B]">{v.host_name ? `with ${v.host_name}` : KIND_LABEL[v.visit_kind]} · {STATUS_LABEL[v.status] ?? v.status}</span></button></li>))}
                {(by[day] ?? []).length === 0 ? <li className="text-xs text-[#94A3B8]">Nothing booked</li> : null}</ul></div>
          </Glass>))}
      </div>
      {open ? <VisitDrawer id={open} role={role} onClose={() => setOpen(null)} onChanged={r.reload} /> : null}
    </Backdrop>
  );
}

export function ApprovalsScreen({ role }: { role: string }) {
  const r = useResource((s) => api.visits({ status: "pending_host_approval", limit: 100 }, { signal: s }), []);
  const now = useNow(); const notice = useNotice(); const act = useAction();
  const [deny, setDeny] = useState<Visit | null>(null); const [open, setOpen] = useState<string | null>(null);
  const [badge, setBadge] = useState<Record<string, string>>({});
  const principal = role === "principal" || role === "super_admin";
  const rows = r.data?.rows ?? [];
  const approve = (v: Visit) => void act.run(async () => { await api.decide(v.id, "approve", undefined, badge[v.id]); notice.say(`${v.visitor_name} approved and checked in.`); r.reload(); });
  return (
    <Backdrop>
      <ScreenHeader title="Approval queue" description="Walk-ins wait here for their host. A flagged visitor can only be let in by a principal." actions={<Btn small variant="secondary" onClick={r.reload}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Refresh</Btn>} />
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}{r.error ? <Banner tone="error">{r.error}</Banner> : null}
      <Glass className="p-4">{!r.loading && rows.length === 0 ? <EmptyNote>No one is waiting.</EmptyNote> : <ul className={PANEL_LIST}>{rows.map((v) => {
        const blocked = v.requires_principal && !principal;
        return <VisitCard key={v.id} v={v} nowMs={now} onOpen={() => setOpen(v.id)} actions={blocked ? <Chip tone="amber">Principal only</Chip> : <>
          <input aria-label={`Badge number for ${v.visitor_name}`} value={badge[v.id] ?? ""} onChange={(e) => setBadge((b) => ({ ...b, [v.id]: e.target.value }))} placeholder="Badge" maxLength={30} className="w-20 rounded-lg border border-[#CBD5E1] bg-white px-2 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-[#167C80]" />
          <Btn small busy={act.busy} onClick={() => approve(v)}>Approve</Btn><Btn small variant="secondary" onClick={() => setDeny(v)}>Decline</Btn></>} />;
      })}</ul>}</Glass>
      {deny ? <DenyModal visit={deny} onClose={() => setDeny(null)} onDone={() => { setDeny(null); notice.say("Declined."); r.reload(); }} /> : null}
      {open ? <VisitDrawer id={open} role={role} onClose={() => setOpen(null)} onChanged={r.reload} /> : null}
    </Backdrop>
  );
}

/** For a host (a teacher or any staff member): the people who have come, or will come, to see them. */
export function MyVisitorsScreen() {
  const r = useResource((s) => api.mine({ signal: s }), []);
  const now = useNow(); const notice = useNotice(); const act = useAction();
  const [deny, setDeny] = useState<Visit | null>(null); const [cancel, setCancel] = useState<Visit | null>(null);
  useEffect(() => { const t = setInterval(r.reload, 30_000); return () => clearInterval(t); }, [r.reload]);
  const rows = r.data?.rows ?? [];
  const groups: [string, string[]][] = [["Waiting for you to approve", ["pending_host_approval"]], ["Expected", ["expected"]], ["With you now", ["checked_in"]], ["Left today", ["checked_out"]]];
  return (
    <Backdrop>
      <ScreenHeader title="My visitors" description="Visitors who have asked for you, and appointments booked with you." actions={<Btn small variant="secondary" onClick={r.reload}><RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />Refresh</Btn>} />
      {notice.node}{act.error ? <Banner tone="error">{act.error}</Banner> : null}{r.error ? <Banner tone="error">{r.error}</Banner> : null}
      {!r.loading && rows.length === 0 ? <Glass className="p-4"><EmptyNote>No visitors for you right now.</EmptyNote></Glass> : null}
      {groups.map(([title, sts]) => { const list = rows.filter((v) => sts.includes(v.status)); return list.length === 0 ? null : (
        <Glass key={title} className="p-4"><h3 className="mb-2 text-sm font-semibold text-[#14283F]">{title}</h3><ul className={PANEL_LIST}>{list.map((v) => (
          <VisitCard key={v.id} v={v} nowMs={now} actions={v.status === "pending_host_approval" ? (v.requires_principal ? <Chip tone="amber">Waiting for a principal</Chip> : <><Btn small busy={act.busy} onClick={() => void act.run(async () => { await api.decide(v.id, "approve"); notice.say(`${v.visitor_name} approved.`); r.reload(); })}>Approve</Btn><Btn small variant="secondary" onClick={() => setDeny(v)}>Decline</Btn></>) : v.status === "expected" ? <Btn small variant="ghost" onClick={() => setCancel(v)}>Cancel</Btn> : undefined} />))}</ul></Glass>); })}
      {deny ? <DenyModal visit={deny} onClose={() => setDeny(null)} onDone={() => { setDeny(null); notice.say("Declined."); r.reload(); }} /> : null}
      {cancel ? <CancelModal visit={cancel} onClose={() => setCancel(null)} onDone={() => { setCancel(null); notice.say("Cancelled."); r.reload(); }} /> : null}
    </Backdrop>
  );
}
