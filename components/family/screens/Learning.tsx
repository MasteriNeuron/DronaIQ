"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { api } from "../api";
import { WithChild, type ChildState } from "../Child";
import type { Child, Slot } from "../types";
import { DAYS, SHORT_DAYS, ATTENDANCE_LABEL, clock, leadingBlanks, monthLabel, monthOf, pctLabel, shiftMonth, timetableGrid, todayIst } from "@/lib/modules/family/ui-logic";
import { Btn, EmptyNote, Panel, ScreenHeader, SearchBox, Status, day, useResource } from "@/components/inventory-procurement/kit";
import { PortalErrorState } from "@/components/portal/PortalErrorState";

type Role = "parent" | "student";
const base = (role: Role) => `/portal/${role}`;
const Load = ({ error, retry }: { error: string; retry: () => void }) => <PortalErrorState compact message={error} onRetry={retry} />;
const Skeleton = () => <div className="h-40 animate-pulse rounded-xl bg-slate-100" aria-busy="true" aria-label="Loading" />;
const Stat = ({ label, value, tone = "" }: { label: string; value: string; tone?: string }) => (
  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4"><p className="text-xs text-[#64748B]">{label}</p><p className={`mt-1 text-xl font-semibold text-[#14283F] ${tone}`}>{value}</p></div>
);

export function OverviewScreen({ state, role }: { state: ChildState; role: Role }) {
  return (
    <WithChild state={state}>{(c) => <Overview c={c} role={role} />}</WithChild>
  );
}
function Overview({ c, role }: { c: Child; role: Role }) {
  const r = useResource((s) => api.overview(c.student_id, { signal: s }), [c.student_id]);
  const o = r.data;
  const links: Array<[string, string, boolean]> = [
    ["Attendance", "attendance", c.access.attendance], ["Timetable", "timetable", c.access.timetable], ["Exams and results", "exams", c.access.results],
    ["Homework", "homework", c.access.homework], ["Leave", "leave", true], ["Requests", "requests", true], ["Library", "/portal/library", true], ["Documents", "/portal/documents", true], ...(role === "parent" ? ([["Fees", "fees", c.access.fees], ["Transport", "transport", c.access.transport]] as Array<[string, string, boolean]>) : []),
  ];
  return (
    <>
      {r.error && !o ? <Load error={r.error} retry={r.reload} /> : !o ? <Skeleton /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Attendance (last 30 days)" value={o.attendance ? pctLabel(o.attendance.pct) : "Not available"} />
            <Stat label="Homework pending" value={o.homework ? String(o.homework.pending) : "Not available"} />
            <Stat label="Next exam" value={o.next_exam ? `${o.next_exam.subject}, ${day(o.next_exam.exam_date)}` : o.access.results ? "None scheduled" : "Not available"} />
            <Stat label="Leave awaiting decision" value={String(o.pending_leave)} />
          </div>
          <Panel title="Today" description={`Timetable for ${day(o.today)}`}>
            {o.timetable_today === null ? <EmptyNote>Timetable is not available for this child.</EmptyNote> : o.timetable_today.length === 0 ? <EmptyNote>No classes today.</EmptyNote> : (
              <ol className="divide-y divide-[#E2E8F0]">{o.timetable_today.map((p) => (
                <li key={p.period_no} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="font-medium text-[#14283F]">Period {p.period_no} · {p.subject}</span><span className="text-xs text-[#64748B]">{[p.teacher, p.room].filter(Boolean).join(" · ")}</span></li>
              ))}</ol>
            )}
          </Panel>
          {o.latest_report_card ? (
            <Panel title="Latest report card"><p className="text-sm text-[#475569]">Overall {pctLabel(o.latest_report_card.overall_pct)}{o.latest_report_card.overall_grade ? `, grade ${o.latest_report_card.overall_grade}` : ""} · <Link className="font-medium text-[#167C80] underline" href={`${base(role)}/exams?child=${c.student_id}`}>Open results</Link></p></Panel>
          ) : null}
        </>
      )}
      <nav aria-label="Sections" className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {links.filter(([, , ok]) => ok).map(([label, to]) => (
          <Link key={to} href={to.startsWith("/") ? to : `${base(role)}/${to}?child=${c.student_id}`} className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3 text-sm font-medium text-[#14283F] hover:border-[#167C80] hover:text-[#167C80]">{label}</Link>
        ))}
      </nav>
    </>
  );
}

export function TimetableScreen({ state }: { state: ChildState }) {
  return <WithChild state={state} need="timetable">{(c) => <Timetable c={c} />}</WithChild>;
}
function Timetable({ c }: { c: Child }) {
  const r = useResource((s) => api.timetable(c.student_id, { signal: s }), [c.student_id]);
  const t = r.data;
  const grid = useMemo(() => timetableGrid(t?.slots ?? []), [t]);
  const bell = useMemo(() => new Map((t?.periods ?? []).map((p) => [p.period_no, p])), [t]);
  const subs = t?.substitutions ?? [];
  return (
    <>
      <ScreenHeader title="Timetable" description={t?.session ? `Session ${t.session}` : undefined} />
      {r.error && !t ? <Load error={r.error} retry={r.reload} /> : !t ? <Skeleton /> : !t.enrolled || grid.periods.length === 0 ? <EmptyNote>No timetable has been published for this class yet.</EmptyNote> : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white">
          <table className="min-w-full text-sm"><caption className="sr-only">Weekly timetable</caption>
            <thead className="bg-[#F5F7F8] text-left text-xs uppercase text-[#64748B]"><tr><th scope="col" className="px-3 py-2">Period</th>{grid.days.map((d) => <th key={d} scope="col" className={`px-3 py-2 ${d === t.day_of_week ? "text-[#167C80]" : ""}`}><span className="hidden sm:inline">{DAYS[d]}</span><span className="sm:hidden">{SHORT_DAYS[d]}</span></th>)}</tr></thead>
            <tbody className="divide-y divide-[#E2E8F0]">{grid.periods.map((p) => (
              <tr key={p}><th scope="row" className="whitespace-nowrap px-3 py-2 text-left align-top font-medium text-[#14283F]">{p}{bell.get(p)?.start_time ? <span className="block text-xs font-normal text-[#64748B]">{clock(bell.get(p)?.start_time)}</span> : null}</th>
                {grid.days.map((d) => { const s: Slot | undefined = grid.cell(d, p) as Slot | undefined; return <td key={d} className="px-3 py-2 align-top">{s ? <><span className="font-medium text-[#14283F]">{s.subject}</span><span className="block text-xs text-[#64748B]">{[s.teacher, s.room].filter(Boolean).join(" · ")}</span></> : <span className="text-[#CBD5E1]" aria-label="Free">–</span>}</td>; })}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {subs.length > 0 ? <Panel title="Substitutions this week">{<ul className="space-y-1 text-sm text-[#475569]">{subs.map((s, i) => <li key={i}>{day(s.date)} · Period {s.period_no} · {s.subject}{s.substitute ? ` with ${s.substitute}` : ""}</li>)}</ul>}</Panel> : null}
    </>
  );
}

export function ExamsScreen({ state, role }: { state: ChildState; role: Role }) {
  return <WithChild state={state} need="results">{(c) => <Exams c={c} role={role} />}</WithChild>;
}
function Exams({ c, role }: { c: Child; role: Role }) {
  const r = useResource((s) => api.exams(c.student_id, { signal: s }), [c.student_id]);
  const cards = useResource((s) => api.reportCards({ signal: s }), []);
  const mine = (cards.data?.items ?? []).filter((x) => x.student_id === c.student_id);
  return (
    <>
      <ScreenHeader title="Exams and results" description="Published schedules and report cards." />
      <Panel title="Report cards">
        {cards.error && !cards.data ? <Load error={cards.error} retry={cards.reload} /> : !c.access.report_cards ? <EmptyNote>Report cards are not available to you for this child.</EmptyNote> : mine.length === 0 ? <EmptyNote>No report card has been published yet.</EmptyNote> : (
          <ul className="divide-y divide-[#E2E8F0]">{mine.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span className="text-[#14283F]">Overall {pctLabel(x.overall_pct)}{x.overall_grade ? ` · grade ${x.overall_grade}` : ""}</span><span className="flex items-center gap-3"><Status value={x.result_status} />{x.published_at ? <span className="text-xs text-[#64748B]">{day(x.published_at)}</span> : null}</span></li>
          ))}</ul>
        )}
        {role === "parent" ? null : null}
      </Panel>
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : r.data.terms.length === 0 ? <EmptyNote>No exam schedule has been published yet.</EmptyNote> : r.data.terms.map((t) => (
        <Panel key={t.id} title={t.name} description={t.starts_on ? `${day(t.starts_on)}${t.ends_on ? ` to ${day(t.ends_on)}` : ""}` : undefined} action={<Status value={t.status} />}>
          {t.schedule.length === 0 ? <EmptyNote>The date sheet is not out yet.</EmptyNote> : (
            <div className="overflow-x-auto"><table className="min-w-full text-sm"><caption className="sr-only">{t.name} date sheet</caption>
              <thead className="text-left text-xs uppercase text-[#64748B]"><tr><th scope="col" className="py-2 pr-3">Subject</th><th scope="col" className="py-2 pr-3">Date</th><th scope="col" className="py-2 pr-3">Time</th><th scope="col" className="py-2">Max marks</th></tr></thead>
              <tbody className="divide-y divide-[#E2E8F0]">{t.schedule.map((s, i) => <tr key={i}><td className="py-2 pr-3 font-medium text-[#14283F]">{s.subject}</td><td className="py-2 pr-3">{s.exam_date ? day(s.exam_date) : "To be announced"}</td><td className="py-2 pr-3">{clock(s.start_time) || "–"}{s.duration_minutes ? ` (${s.duration_minutes} min)` : ""}</td><td className="py-2">{s.max_marks}</td></tr>)}</tbody></table></div>
          )}
        </Panel>
      ))}
    </>
  );
}

export function AttendanceScreen({ state, role }: { state: ChildState; role: Role }) {
  return <WithChild state={state} need="attendance">{(c) => <Attendance c={c} role={role} />}</WithChild>;
}
function Attendance({ c, role }: { c: Child; role: Role }) {
  const [month, setMonth] = useState(monthOf(todayIst()));
  const r = useResource((s) => api.attendance(role, month, { signal: s }), [role, month]);
  const m = (r.data?.items ?? []).find((x) => x.student_id === c.student_id);
  const byDate = new Map((m?.days ?? []).map((d) => [d.date, d]));
  const dim = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const tone: Record<string, string> = { present: "bg-emerald-50 text-emerald-800", absent: "bg-red-50 text-red-800", late: "bg-amber-50 text-amber-800", half_day: "bg-amber-50 text-amber-800", excused: "bg-sky-50 text-sky-800" };
  return (
    <>
      <ScreenHeader title="Attendance" description="Marked by the school each day." actions={<>
        <Btn variant="secondary" small onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">Previous</Btn>
        <span className="min-w-32 text-center text-sm font-medium text-[#14283F]">{monthLabel(month)}</span>
        <Btn variant="secondary" small onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= monthOf(todayIst())} aria-label="Next month">Next</Btn></>} />
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : !m ? <EmptyNote>No attendance has been marked for this month.</EmptyNote> : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Attendance" value={pctLabel(m.summary.attendance_pct)} /><Stat label="Present" value={String(m.summary.present)} /><Stat label="Absent" value={String(m.summary.absent)} /><Stat label="Late" value={String(m.summary.late)} /><Stat label="Excused" value={String(m.summary.excused)} />
          </div>
          <Panel title={monthLabel(month)}>
            <div className="grid grid-cols-7 gap-1 text-center text-xs" role="grid" aria-label="Attendance calendar">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <div key={d} className="py-1 font-medium text-[#64748B]">{d}</div>)}
              {Array.from({ length: leadingBlanks(month) }, (_, i) => <div key={`b${i}`} />)}
              {Array.from({ length: dim }, (_, i) => { const date = `${month}-${String(i + 1).padStart(2, "0")}`; const d = byDate.get(date); return (
                <div key={date} title={d ? `${ATTENDANCE_LABEL[d.status] ?? d.status}${d.remarks ? `: ${d.remarks}` : ""}` : "Not marked"} className={`rounded-md py-1.5 ${d ? tone[d.status] ?? "bg-slate-50" : "text-[#94A3B8]"}`}><span className="block font-medium">{i + 1}</span><span className="block text-[10px]">{d ? ATTENDANCE_LABEL[d.status] ?? d.status : ""}</span></div>); })}
            </div>
          </Panel>
        </>
      )}
    </>
  );
}

export function HomeworkScreen({ state }: { state: ChildState }) {
  return <WithChild state={state} need="homework">{() => <Homework />}</WithChild>;
}
function Homework() {
  const r = useResource((s) => api.homework({ signal: s }), []);
  const links = useResource((s) => api.classLinks({ signal: s }), []);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"all" | "open" | "past">("open");
  const today = todayIst();
  const rows = (r.data?.items ?? []).filter((h) => h.title.toLowerCase().includes(q.trim().toLowerCase()) && (filter === "all" || (filter === "open" ? h.due_at.slice(0, 10) >= today : h.due_at.slice(0, 10) < today)));
  return (
    <>
      <ScreenHeader title="Homework and resources" description="Set by teachers for your class." />
      <div className="flex flex-wrap items-center gap-2"><div className="min-w-48 flex-1"><SearchBox value={q} onChange={setQ} placeholder="Search homework" /></div>
        {(["open", "past", "all"] as const).map((f) => <Btn key={f} variant={filter === f ? "primary" : "secondary"} small onClick={() => setFilter(f)} aria-pressed={filter === f}>{f === "open" ? "Due soon" : f === "past" ? "Past" : "All"}</Btn>)}</div>
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : rows.length === 0 ? <EmptyNote>{q ? "No homework matches your search." : "No homework in this view."}</EmptyNote> : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{rows.map((h) => (
          <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span><span className="font-medium text-[#14283F]">{h.localized_title ?? h.title}</span>{h.subject ? <span className="block text-xs text-[#64748B]">{h.subject}</span> : null}</span><span className="text-xs text-[#64748B]">Due {day(h.due_at)}</span></li>
        ))}</ul>
      )}
      <Panel title="Learning links" description="Online classroom and resources shared by teachers.">
        {links.error && !links.data ? <Load error={links.error} retry={links.reload} /> : (links.data?.items ?? []).length === 0 ? <EmptyNote>No links shared yet.</EmptyNote> : (
          <ul className="space-y-1.5 text-sm">{(links.data?.items ?? []).map((l) => <li key={l.id}><a className="font-medium text-[#167C80] underline" href={l.url} target="_blank" rel="noopener noreferrer">{l.label}</a> <span className="text-xs text-[#64748B]">({l.link_kind})</span></li>)}</ul>
        )}
      </Panel>
    </>
  );
}
