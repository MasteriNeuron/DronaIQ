"use client";

import { useMemo, useState } from "react";
import { BookOpen, CalendarClock, CheckCircle2, Clock3, DoorOpen } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatIstDateTime } from "@/lib/portal/format";
import {
  buildStudentSchedule,
  getIstCurrentHm,
  getStudentSlotTiming,
  type StudentSlotTiming,
} from "./api";
import type {
  StudentBellPeriod,
  StudentPortalResponse,
} from "./types";

export interface StudyPlanSectionProps {
  primary: StudentPortalResponse;
  bellPeriodsByNo: Record<number, StudentBellPeriod>;
  bellScheduleName: string | null;
}

const TIMING_BADGE: Record<
  Exclude<StudentSlotTiming, "unscheduled">,
  { label: string; variant: StatusBadgeVariant }
> = {
  in_progress: { label: "In progress", variant: "success" },
  upcoming: { label: "Upcoming", variant: "info" },
  completed: { label: "Done", variant: "neutral" },
};

export function StudyPlanSection({
  primary,
  bellPeriodsByNo,
  bellScheduleName,
}: StudyPlanSectionProps) {
  const [selectedSubject, setSelectedSubject] = useState<string>("ALL");

  const schedule = useMemo(
    () => buildStudentSchedule(primary, bellPeriodsByNo),
    [primary, bellPeriodsByNo],
  );

  const subjects = useMemo(() => {
    const set = new Set<string>();
    for (const s of schedule) {
      if (s.subject.trim()) set.add(s.subject.trim());
    }
    for (const hw of primary.upcoming_homework) {
      if (hw.subject.trim()) set.add(hw.subject.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [schedule, primary.upcoming_homework]);

  const activeFilter =
    selectedSubject !== "ALL" && subjects.includes(selectedSubject)
      ? selectedSubject
      : "ALL";

  const filteredSchedule =
    activeFilter === "ALL"
      ? schedule
      : schedule.filter((s) => s.subject.trim() === activeFilter);

  const filteredHomework =
    activeFilter === "ALL"
      ? primary.upcoming_homework
      : primary.upcoming_homework.filter((h) => h.subject.trim() === activeFilter);

  const nowHm = getIstCurrentHm();
  const totalHw = filteredHomework.length;
  const submittedHw = filteredHomework.filter((h) => h.submitted).length;

  return (
    <section id="study-plan" aria-label="Subjects, timetable, and homework" className="space-y-4">
      {/* Dynamic subject filter bar built strictly from returned API subjects */}
      {subjects.length > 1 ? (
        <div className="flex flex-wrap items-center gap-2 rounded-[18px] border border-[#EAE4DA] bg-white px-4 py-3 shadow-xs">
          <span className="mr-1 text-xs font-semibold text-[#64748B]">Subjects:</span>
          <button
            type="button"
            onClick={() => setSelectedSubject("ALL")}
            aria-pressed={activeFilter === "ALL"}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              activeFilter === "ALL"
                ? "bg-[#1E293B] text-white shadow-xs"
                : "border border-[#EAE4DA] bg-[#FAF7F2] text-[#17243D] hover:bg-[#EEF2FF]"
            }`}
          >
            All ({subjects.length})
          </button>
          {subjects.map((subject) => {
            const selected = activeFilter === subject;
            return (
              <button
                key={subject}
                type="button"
                onClick={() => setSelectedSubject(subject)}
                aria-pressed={selected}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? "bg-[#4338CA] text-white shadow-xs"
                    : "border border-[#EAE4DA] bg-[#FAF7F2] text-[#17243D] hover:bg-[#EEF2FF]"
                }`}
              >
                {subject}
              </button>
            );
          })}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Today's Timetable */}
        <SectionCard
          id="timetable"
          title="Today's Timetable"
          description={
            bellScheduleName
              ? `Schedule periods matched with ${bellScheduleName}`
              : "Your scheduled periods for today in period order"
          }
          action={
            filteredSchedule.length > 0 ? (
              <span className="inline-flex items-center rounded-full bg-[#EEF2FF] px-2.5 py-1 text-xs font-semibold text-[#4338CA] tabular-nums">
                {filteredSchedule.length} {filteredSchedule.length === 1 ? "class" : "classes"}
              </span>
            ) : undefined
          }
          empty={{
            isEmpty: filteredSchedule.length === 0,
            content: (
              <PortalEmptyState
                icon={<BookOpen className="h-5 w-5 text-[#4338CA]" />}
                title={
                  activeFilter === "ALL"
                    ? "No classes scheduled for today"
                    : `No ${activeFilter} classes today`
                }
                message={
                  activeFilter === "ALL"
                    ? "Your section timetable has no active periods for today."
                    : "Select 'All' above to view your remaining classes for today."
                }
              />
            ),
          }}
          className="rounded-[20px] border-[#EAE4DA]"
        >
          <ol className="space-y-2.5">
            {filteredSchedule.map((slot) => {
              const timing = getStudentSlotTiming(slot, nowHm);
              const isCurrent = timing === "in_progress";

              return (
                <li
                  key={slot.key}
                  className={`flex items-center justify-between gap-3 rounded-[16px] border px-4 py-3 transition ${
                    isCurrent
                      ? "border-[#4338CA]/40 bg-[#EEF2FF]/75"
                      : "border-[#EAE4DA] bg-[#FAF7F2]/55"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3.5">
                    <div
                      className={`flex h-10 w-12 shrink-0 flex-col items-center justify-center rounded-xl text-center tabular-nums ${
                        isCurrent
                          ? "bg-[#4338CA] text-white"
                          : "bg-white text-[#17243D] shadow-xs"
                      }`}
                    >
                      <span className="text-[10px] font-medium opacity-75">Pd</span>
                      <span className="text-sm font-bold leading-tight">{slot.period_no}</span>
                    </div>

                    <div className="min-w-0">
                      <p className="truncate font-sans text-sm font-semibold text-[#17243D]">
                        {slot.subject}
                      </p>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                        {slot.room ? (
                          <span className="inline-flex items-center gap-1">
                            <DoorOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Room {slot.room}</span>
                          </span>
                        ) : null}
                        {slot.periodLabel ? <span>{slot.periodLabel}</span> : null}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {slot.start_time && slot.end_time ? (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[#17243D] tabular-nums">
                        <Clock3 className="h-3.5 w-3.5 text-[#4338CA]" aria-hidden="true" />
                        <span>
                          {slot.start_time} – {slot.end_time}
                        </span>
                      </span>
                    ) : null}
                    {timing !== "unscheduled" ? (
                      <StatusBadge variant={TIMING_BADGE[timing].variant}>
                        {TIMING_BADGE[timing].label}
                      </StatusBadge>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </SectionCard>

        {/* Upcoming Homework & Study Tasks */}
        <SectionCard
          id="homework"
          title="Upcoming Homework (Next 7 Days)"
          description="Published assignments due in the coming week"
          action={
            totalHw > 0 ? (
              <span className="inline-flex items-center rounded-full bg-[#FFF1E6] px-2.5 py-1 text-xs font-semibold text-[#9A3412] tabular-nums">
                {submittedHw}/{totalHw} submitted
              </span>
            ) : undefined
          }
          empty={{
            isEmpty: filteredHomework.length === 0,
            content: (
              <PortalEmptyState
                icon={<CheckCircle2 className="h-5 w-5 text-[#15803D]" />}
                title={
                  activeFilter === "ALL"
                    ? "No upcoming homework"
                    : `No upcoming ${activeFilter} homework`
                }
                message={
                  activeFilter === "ALL"
                    ? "Published assignments due in the next 7 days will appear here."
                    : "Select 'All' above to view assignments for other subjects."
                }
              />
            ),
          }}
          className="rounded-[20px] border-[#EAE4DA]"
        >
          <div className="space-y-2.5">
            {filteredHomework.map((hw) => (
              <article
                key={hw.id}
                className={`rounded-[16px] border p-3.5 ${
                  hw.submitted
                    ? "border-emerald-200/80 bg-[#EAF7F1]/55"
                    : "border-[#EAE4DA] bg-white"
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block rounded-lg bg-[#EEF2FF] px-2 py-0.5 text-[11px] font-semibold text-[#4338CA]">
                      {hw.subject}
                    </span>
                    <h3 className="mt-1.5 font-sans text-sm font-semibold text-[#17243D]">
                      {hw.title}
                    </h3>
                  </div>

                  <StatusBadge variant={hw.submitted ? "success" : "warning"}>
                    {hw.submitted ? "Submitted" : "Pending"}
                  </StatusBadge>
                </div>

                <div className="mt-2.5 flex items-center gap-1.5 text-xs text-[#64748B]">
                  <CalendarClock className="h-3.5 w-3.5 text-[#4338CA]" aria-hidden="true" />
                  <span>Due {formatIstDateTime(hw.due_at)}</span>
                </div>
              </article>
            ))}
          </div>
        </SectionCard>
      </div>
    </section>
  );
}
