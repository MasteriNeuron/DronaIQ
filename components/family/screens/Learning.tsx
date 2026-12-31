"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { api } from "../api";
import { WithChild, type ChildState } from "../Child";
import { FamilyAttendanceRing, FamilyStatCard } from "../FamilyVisuals";
import type { Child, Slot } from "../types";
import { DAYS, SHORT_DAYS, ATTENDANCE_LABEL, clock, leadingBlanks, monthLabel, monthOf, pctLabel, shiftMonth, timetableGrid, todayIst } from "@/lib/modules/family/ui-logic";
import { Btn, EmptyNote, Panel, ScreenHeader, SearchBox, Status, day, useResource } from "@/components/inventory-procurement/kit";
import { PortalErrorState } from "@/components/portal/PortalErrorState";

type Role = "parent" | "student";
const base = (role: Role) => `/portal/${role}`;
const Load = ({ error, retry }: { error: string; retry: () => void }) => <PortalErrorState compact message={error} onRetry={retry} />;
const Skeleton = () => <div className="fam-skeleton h-44" aria-busy="true" aria-label="Loading" />;

export function OverviewScreen({ state, role }: { state: ChildState; role: Role }) {
  return (
    <WithChild state={state}>{(c) => <Overview c={c} role={role} />}</WithChild>
  );
}

function Overview({ c, role }: { c: Child; role: Role }) {
  const r = useResource((s) => api.overview(c.student_id, { signal: s }), [c.student_id]);
  const o = r.data;
  const links: Array<[string, string, string, boolean]> = [
    ["Attendance", "Monthly register & trends", "attendance", c.access.attendance],
    ["Timetable", "Weekly classes & bells", "timetable", c.access.timetable],
    ["Exams & Results", "Date sheets & report cards", "exams", c.access.results],
    ["Homework", "Tasks & learning links", "homework", c.access.homework],
    ["Leave", role === "parent" ? "Apply & track leave" : "View leave history", "leave", true],
    ["Requests", "Tickets & certificates", "requests", true],
    ["Library", "Catalogue & loans", "/portal/library", true],
    ["Documents", "Verified certificates", "/portal/documents", true],
    ...(role === "parent"
      ? ([
          ["Fees & Receipts", "Dues & payment history", "fees", c.access.fees],
          ["Transport", "Route & live updates", "transport", c.access.transport],
        ] as Array<[string, string, string, boolean]>)
      : []),
  ];

  return (
    <>
      {r.error && !o ? (
        <Load error={r.error} retry={r.reload} />
      ) : !o ? (
        <Skeleton />
      ) : (
        <>
          <div className="fam-stat-grid">
            <FamilyStatCard
              label="Attendance (30 days)"
              value={o.attendance ? pctLabel(o.attendance.pct) : "Not available"}
              sub={o.attendance?.latest ? `Latest: ${ATTENDANCE_LABEL[o.attendance.latest.status] ?? o.attendance.latest.status}` : undefined}
            />
            <FamilyStatCard
              label="Homework Pending"
              value={o.homework ? String(o.homework.pending) : "Not available"}
              sub={o.homework?.next_due ? `Next due ${day(o.homework.next_due)}` : "All caught up"}
            />
            <FamilyStatCard
              label="Next Exam"
              value={o.next_exam ? o.next_exam.subject : o.access.results ? "None scheduled" : "Not available"}
              sub={o.next_exam ? `${day(o.next_exam.exam_date)} · ${o.next_exam.term}` : undefined}
            />
            <FamilyStatCard
              label="Pending Leave"
              value={String(o.pending_leave)}
              sub={o.pending_leave > 0 ? "Awaiting school decision" : "No pending requests"}
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="fam-card">
              <div className="fam-card-header">
                <div>
                  <h2 className="fam-card-title">Today&apos;s Classes</h2>
                  <p className="fam-card-desc">Scheduled periods for {day(o.today)}</p>
                </div>
                <Link
                  href={`${base(role)}/timetable?child=${c.student_id}`}
                  className="text-xs font-semibold text-[#10243D] underline decoration-[#D2A64A] underline-offset-4 hover:text-[#0A2142]"
                >
                  Full timetable →
                </Link>
              </div>
              {o.timetable_today === null ? (
                <EmptyNote>Timetable is not available for this child.</EmptyNote>
              ) : o.timetable_today.length === 0 ? (
                <EmptyNote>No classes scheduled today.</EmptyNote>
              ) : (
                <ol className="divide-y divide-[#E2E8F0]">
                  {o.timetable_today.map((p) => (
                    <li key={p.period_no} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                      <span className="flex items-center gap-2.5">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-[#10243D]/10 text-xs font-bold text-[#10243D]">
                          {p.period_no}
                        </span>
                        <span className="font-semibold text-[#0A2142]">{p.subject}</span>
                      </span>
                      <span className="text-xs text-[#64748B]">
                        {[p.teacher, p.room].filter(Boolean).join(" · ") || "—"}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="fam-card">
              <div className="fam-card-header">
                <div>
                  <h2 className="fam-card-title">Attendance Snapshot</h2>
                  <p className="fam-card-desc">
                    {o.attendance ? `Last ${o.attendance.window_days} days summary` : "Attendance summary"}
                  </p>
                </div>
                {c.access.attendance ? (
                  <Link
                    href={`${base(role)}/attendance?child=${c.student_id}`}
                    className="text-xs font-semibold text-[#10243D] underline decoration-[#D2A64A] underline-offset-4 hover:text-[#0A2142]"
                  >
                    Open calendar →
                  </Link>
                ) : null}
              </div>
              {o.attendance ? (
                <FamilyAttendanceRing
                  pct={o.attendance.pct}
                  present={o.attendance.present}
                  absent={o.attendance.absent}
                  late={o.attendance.late}
                  excused={o.attendance.excused}
                />
              ) : (
                <EmptyNote>Attendance data is not available for this child.</EmptyNote>
              )}
            </section>
          </div>

          {o.latest_report_card ? (
            <section className="fam-card">
              <div className="fam-card-header">
                <div>
                  <h2 className="fam-card-title">Latest Published Report Card</h2>
                  <p className="fam-card-desc">
                    {o.latest_report_card.published_at ? `Published ${day(o.latest_report_card.published_at)}` : "Official academic summary"}
                  </p>
                </div>
                <Link
                  className="text-xs font-semibold text-[#10243D] underline decoration-[#D2A64A] underline-offset-4"
                  href={`${base(role)}/exams?child=${c.student_id}`}
                >
                  Open results →
                </Link>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-base font-bold text-[#0A2142]">
                  Overall {pctLabel(o.latest_report_card.overall_pct)}
                  {o.latest_report_card.overall_grade ? ` · Grade ${o.latest_report_card.overall_grade}` : ""}
                </p>
                <Status value={o.latest_report_card.result_status} />
              </div>
            </section>
          ) : null}
        </>
      )}

      <nav aria-label="Sections" className="fam-tile-grid">
        {links
          .filter(([, , , ok]) => ok)
          .map(([label, desc, to]) => (
            <Link
              key={to}
              href={to.startsWith("/") ? to : `${base(role)}/${to}?child=${c.student_id}`}
              className="fam-tile"
            >
              <span className="fam-tile-title">{label}</span>
              <span className="fam-tile-desc">{desc}</span>
            </Link>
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
  const [mobileDay, setMobileDay] = useState<number | null>(null);
  const selectedDay = mobileDay ?? (t?.day_of_week && grid.days.includes(t.day_of_week) ? t.day_of_week : grid.days[0] ?? 1);

  return (
    <>
      <ScreenHeader title="Timetable" description={t?.session ? `Academic Session ${t.session}` : "Weekly class schedule"} />
      {r.error && !t ? (
        <Load error={r.error} retry={r.reload} />
      ) : !t ? (
        <Skeleton />
      ) : !t.enrolled || grid.periods.length === 0 ? (
        <EmptyNote>No timetable has been published for this class yet.</EmptyNote>
      ) : (
        <>
          {/* Mobile Day-by-Day View */}
          <div className="space-y-3 sm:hidden">
            <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Days">
              {grid.days.map((d) => (
                <button
                  key={d}
                  type="button"
                  role="tab"
                  aria-selected={selectedDay === d}
                  onClick={() => setMobileDay(d)}
                  className={
                    selectedDay === d
                      ? "rounded-full bg-[#0A2142] px-3.5 py-1.5 text-xs font-semibold text-white"
                      : "rounded-full border border-[#E2E8F0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#64748B]"
                  }
                >
                  {SHORT_DAYS[d]}
                </button>
              ))}
            </div>
            <div className="fam-card space-y-2.5">
              {grid.periods.map((p) => {
                const s: Slot | undefined = grid.cell(selectedDay, p) as Slot | undefined;
                return (
                  <div key={p} className="flex items-start justify-between gap-3 border-b border-[#E2E8F0] pb-2.5 last:border-b-0 last:pb-0">
                    <div>
                      <p className="text-xs font-semibold text-[#64748B]">
                        Period {p}
                        {bell.get(p)?.start_time ? ` · ${clock(bell.get(p)?.start_time)}` : ""}
                      </p>
                      <p className="text-sm font-semibold text-[#0A2142]">{s ? s.subject : "Free period"}</p>
                    </div>
                    {s ? (
                      <span className="text-right text-xs text-[#64748B]">
                        {[s.teacher, s.room].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Desktop & Tablet Weekly Matrix */}
          <div className="hidden overflow-x-auto rounded-2xl border border-[#E2E8F0] bg-white shadow-xs sm:block">
            <table className="min-w-full text-sm">
              <caption className="sr-only">Weekly timetable</caption>
              <thead className="bg-[#F5F7FB] text-left text-xs uppercase tracking-wider text-[#64748B]">
                <tr>
                  <th scope="col" className="px-4 py-3">Period</th>
                  {grid.days.map((d) => (
                    <th
                      key={d}
                      scope="col"
                      className={`px-4 py-3 ${d === t.day_of_week ? "bg-[#0A2142] text-[#D2A64A]" : ""}`}
                    >
                      {DAYS[d]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {grid.periods.map((p) => (
                  <tr key={p} className="hover:bg-[#FAFBFD]">
                    <th scope="row" className="whitespace-nowrap px-4 py-3 text-left align-top font-semibold text-[#0A2142]">
                      Period {p}
                      {bell.get(p)?.start_time ? (
                        <span className="block text-xs font-normal text-[#64748B]">
                          {clock(bell.get(p)?.start_time)}
                        </span>
                      ) : null}
                    </th>
                    {grid.days.map((d) => {
                      const s: Slot | undefined = grid.cell(d, p) as Slot | undefined;
                      const isToday = d === t.day_of_week;
                      return (
                        <td key={d} className={`px-4 py-3 align-top ${isToday ? "bg-[#D2A64A]/5" : ""}`}>
                          {s ? (
                            <>
                              <span className="font-semibold text-[#0A2142]">{s.subject}</span>
                              <span className="mt-0.5 block text-xs text-[#64748B]">
                                {[s.teacher, s.room].filter(Boolean).join(" · ")}
                              </span>
                            </>
                          ) : (
                            <span className="text-[#CBD5E1]" aria-label="Free">–</span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {subs.length > 0 ? (
        <Panel title="Substitutions this week">
          <ul className="space-y-1.5 text-sm text-[#475569]">
            {subs.map((s, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2">
                <span className="fam-pill fam-pill-warning">{day(s.date)}</span>
                <span className="font-medium text-[#0A2142]">Period {s.period_no} · {s.subject}</span>
                {s.substitute ? <span className="text-xs text-[#64748B]">with {s.substitute}</span> : null}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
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
      <ScreenHeader
        title="Exams and results"
        description={role === "parent" ? "Published examination schedules and official report cards." : "Your exam date sheets and published results."}
      />
      <section className="fam-card">
        <div className="fam-card-header">
          <div>
            <h2 className="fam-card-title">Published Report Cards</h2>
            <p className="fam-card-desc">Verified term grades and overall performance</p>
          </div>
        </div>
        {cards.error && !cards.data ? (
          <Load error={cards.error} retry={cards.reload} />
        ) : !c.access.report_cards ? (
          <EmptyNote>Report cards are not available to you for this child.</EmptyNote>
        ) : mine.length === 0 ? (
          <EmptyNote>No report card has been published yet.</EmptyNote>
        ) : (
          <ul className="divide-y divide-[#E2E8F0]">
            {mine.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-semibold text-[#0A2142]">
                    Overall {pctLabel(x.overall_pct)}
                    {x.overall_grade ? ` · Grade ${x.overall_grade}` : ""}
                  </p>
                  {x.published_at ? (
                    <p className="text-xs text-[#64748B]">Published {day(x.published_at)}</p>
                  ) : null}
                </div>
                <Status value={x.result_status} />
              </li>
            ))}
          </ul>
        )}
      </section>

      {r.error && !r.data ? (
        <Load error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Skeleton />
      ) : r.data.terms.length === 0 ? (
        <EmptyNote>No exam schedule has been published yet.</EmptyNote>
      ) : (
        r.data.terms.map((t) => (
          <Panel
            key={t.id}
            title={t.name}
            description={t.starts_on ? `${day(t.starts_on)}${t.ends_on ? ` to ${day(t.ends_on)}` : ""}` : undefined}
            action={<Status value={t.status} />}
          >
            {t.schedule.length === 0 ? (
              <EmptyNote>The date sheet is not out yet.</EmptyNote>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <caption className="sr-only">{t.name} date sheet</caption>
                  <thead className="bg-[#F5F7FB] text-left text-xs uppercase tracking-wider text-[#64748B]">
                    <tr>
                      <th scope="col" className="px-3 py-2.5">Subject</th>
                      <th scope="col" className="px-3 py-2.5">Date</th>
                      <th scope="col" className="px-3 py-2.5">Time</th>
                      <th scope="col" className="px-3 py-2.5">Max Marks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {t.schedule.map((s, i) => (
                      <tr key={i} className="hover:bg-[#FAFBFD]">
                        <td className="px-3 py-2.5 font-semibold text-[#0A2142]">{s.subject}</td>
                        <td className="px-3 py-2.5">{s.exam_date ? day(s.exam_date) : "To be announced"}</td>
                        <td className="px-3 py-2.5 tabular-nums">
                          {clock(s.start_time) || "–"}
                          {s.duration_minutes ? ` (${s.duration_minutes} min)` : ""}
                        </td>
                        <td className="px-3 py-2.5 font-medium tabular-nums">{s.max_marks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        ))
      )}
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
  const cellClass: Record<string, string> = {
    present: "fam-cal-cell fam-cal-cell-present",
    absent: "fam-cal-cell fam-cal-cell-absent",
    late: "fam-cal-cell fam-cal-cell-late",
    half_day: "fam-cal-cell fam-cal-cell-half_day",
    excused: "fam-cal-cell fam-cal-cell-excused",
  };

  return (
    <>
      <ScreenHeader
        title="Attendance"
        description="Daily register marked by the school."
        actions={
          <>
            <Btn variant="secondary" small onClick={() => setMonth(shiftMonth(month, -1))} aria-label="Previous month">
              Previous
            </Btn>
            <span className="min-w-32 text-center text-sm font-semibold text-[#0A2142]">{monthLabel(month)}</span>
            <Btn
              variant="secondary"
              small
              onClick={() => setMonth(shiftMonth(month, 1))}
              disabled={month >= monthOf(todayIst())}
              aria-label="Next month"
            >
              Next
            </Btn>
          </>
        }
      />

      {r.error && !r.data ? (
        <Load error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Skeleton />
      ) : !m ? (
        <EmptyNote>No attendance has been marked for this month.</EmptyNote>
      ) : (
        <>
          <section className="fam-card">
            <FamilyAttendanceRing
              pct={m.summary.attendance_pct}
              present={m.summary.present}
              absent={m.summary.absent}
              late={m.summary.late}
              excused={m.summary.excused}
            />
          </section>

          <section className="fam-card">
            <div className="fam-card-header">
              <div>
                <h2 className="fam-card-title">{monthLabel(month)}</h2>
                <p className="fam-card-desc">Hover or tap any day to inspect attendance status</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <span className="fam-pill fam-pill-success">Present</span>
                <span className="fam-pill fam-pill-danger">Absent</span>
                <span className="fam-pill fam-pill-warning">Late / Half</span>
                <span className="fam-pill fam-pill-info">Excused</span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-xs" role="grid" aria-label="Attendance calendar">
              {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
                <div key={d} className="py-1.5 font-semibold uppercase tracking-wider text-[#64748B]">
                  {d}
                </div>
              ))}
              {Array.from({ length: leadingBlanks(month) }, (_, i) => (
                <div key={`b${i}`} />
              ))}
              {Array.from({ length: dim }, (_, i) => {
                const date = `${month}-${String(i + 1).padStart(2, "0")}`;
                const d = byDate.get(date);
                return (
                  <div
                    key={date}
                    title={d ? `${ATTENDANCE_LABEL[d.status] ?? d.status}${d.remarks ? `: ${d.remarks}` : ""}` : "Not marked"}
                    className={d ? cellClass[d.status] ?? "fam-cal-cell fam-cal-cell-empty" : "fam-cal-cell fam-cal-cell-empty"}
                  >
                    <span className="block font-semibold tabular-nums">{i + 1}</span>
                    <span className="block truncate text-[10px]">
                      {d ? ATTENDANCE_LABEL[d.status] ?? d.status : "—"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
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
  const rows = (r.data?.items ?? []).filter(
    (h) =>
      h.title.toLowerCase().includes(q.trim().toLowerCase()) &&
      (filter === "all" || (filter === "open" ? h.due_at.slice(0, 10) >= today : h.due_at.slice(0, 10) < today)),
  );

  return (
    <>
      <ScreenHeader title="Homework and resources" description="Assignments and curated classroom links shared by teachers." />
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-48 flex-1">
          <SearchBox value={q} onChange={setQ} placeholder="Search homework by title" />
        </div>
        {(["open", "past", "all"] as const).map((f) => (
          <Btn key={f} variant={filter === f ? "primary" : "secondary"} small onClick={() => setFilter(f)} aria-pressed={filter === f}>
            {f === "open" ? "Due soon" : f === "past" ? "Past" : "All"}
          </Btn>
        ))}
      </div>

      {r.error && !r.data ? (
        <Load error={r.error} retry={r.reload} />
      ) : !r.data ? (
        <Skeleton />
      ) : rows.length === 0 ? (
        <EmptyNote>{q ? "No homework matches your search." : "No homework in this view."}</EmptyNote>
      ) : (
        <section className="fam-card">
          <ul className="divide-y divide-[#E2E8F0]">
            {rows.map((h) => {
              const isPast = h.due_at.slice(0, 10) < today;
              return (
                <li key={h.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-semibold text-[#0A2142]">{h.localized_title ?? h.title}</p>
                    <p className="mt-0.5 text-xs text-[#64748B]">
                      {h.subject ?? "General"} · Assigned {day(h.assigned_on)}
                    </p>
                  </div>
                  <span className={isPast ? "fam-pill fam-pill-neutral" : "fam-pill fam-pill-warning"}>
                    Due {day(h.due_at)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="fam-card">
        <div className="fam-card-header">
          <div>
            <h2 className="fam-card-title">Learning Resources &amp; Classroom Links</h2>
            <p className="fam-card-desc">Online classroom materials and study links shared by teachers</p>
          </div>
        </div>
        {links.error && !links.data ? (
          <Load error={links.error} retry={links.reload} />
        ) : (links.data?.items ?? []).length === 0 ? (
          <EmptyNote>No learning links shared yet.</EmptyNote>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(links.data?.items ?? []).map((l) => (
              <a
                key={l.id}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFD] px-4 py-3 text-sm transition hover:border-[#D2A64A] hover:bg-white"
              >
                <span className="font-semibold text-[#0A2142]">{l.label}</span>
                <span className="fam-pill fam-pill-info">{l.link_kind}</span>
              </a>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
