import { BookOpenCheck, CalendarClock, CheckCircle2, Clock3, DoorOpen, Users } from "lucide-react";
import type { NextClassResolution } from "./api";

export interface NextClassCardProps {
  resolution: NextClassResolution;
  totalPeriodsToday: number;
  bellScheduleName: string | null;
}

export function NextClassCard({
  resolution,
  totalPeriodsToday,
  bellScheduleName,
}: NextClassCardProps) {
  const entry = resolution.entry;

  if (resolution.status === "none") {
    return (
      <section
        id="next-class"
        aria-label="Next class"
        className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#1648C7] via-[#2563D9] to-[#3978EE] p-6 text-white shadow-sm"
      >
        <div
          className="pointer-events-none absolute -top-12 -right-12 h-40 w-40 rounded-full bg-[#42BDE8]/20"
          aria-hidden="true"
        />
        <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-[#E7F6FC]">
              <CalendarClock className="h-3.5 w-3.5 text-[#42BDE8]" aria-hidden="true" />
              <span>Today&apos;s Next Class</span>
            </span>
            <h2 className="mt-3 font-sans text-lg font-semibold tracking-tight sm:text-xl">
              No classes scheduled for today
            </h2>
            <p className="mt-1 max-w-xl text-sm text-[#D8E3FB]">
              Your timetable and substitution roster show no assigned periods for today.
            </p>
          </div>
        </div>
      </section>
    );
  }

  if (resolution.status === "finished_today" || !entry) {
    return (
      <section
        id="next-class"
        aria-label="Next class"
        className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#1648C7] via-[#2563D9] to-[#3978EE] p-6 text-white shadow-sm"
      >
        <div
          className="pointer-events-none absolute -right-10 -bottom-12 h-44 w-44 rounded-full bg-[#42BDE8]/20"
          aria-hidden="true"
        />
        <div className="relative flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 px-2.5 py-1 text-xs font-semibold text-[#E7F6FC]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#42BDE8]" aria-hidden="true" />
              <span>Schedule Complete</span>
            </span>
            <h2 className="mt-3 font-sans text-lg font-semibold tracking-tight sm:text-xl">
              All {totalPeriodsToday} scheduled {totalPeriodsToday === 1 ? "class has" : "classes have"} concluded for today
            </h2>
            <p className="mt-1 text-sm text-[#D8E3FB]">
              Use the sections below to review pending homework grading or parent messages.
            </p>
          </div>
          {bellScheduleName ? (
            <div className="shrink-0 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-medium text-[#E7F6FC]">
              Bell schedule: {bellScheduleName}
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  const badgeText =
    resolution.status === "active"
      ? "In progress now"
      : resolution.status === "upcoming"
        ? "Up next"
        : "Scheduled today";

  return (
    <section
      id="next-class"
      aria-label="Featured next class"
      className="relative overflow-hidden rounded-[22px] bg-gradient-to-br from-[#1648C7] via-[#2563D9] to-[#3978EE] p-6 text-white shadow-sm sm:p-7"
    >
      {/* Restrained abstract geometry for depth without distraction */}
      <div
        className="pointer-events-none absolute -top-14 -right-10 h-48 w-48 rounded-full bg-[#42BDE8]/20"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute right-24 -bottom-16 h-32 w-32 rounded-full bg-white/10"
        aria-hidden="true"
      />

      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/18 px-2.5 py-1 text-xs font-semibold text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-[#42BDE8]" aria-hidden="true" />
              <span>{badgeText}</span>
            </span>

            <span className="inline-flex items-center rounded-lg bg-[#123FAE]/70 px-2.5 py-1 text-xs font-medium text-[#E7F6FC] tabular-nums">
              {entry.periodLabel ?? `Period ${entry.period_no}`}
            </span>

            {entry.isSubstitution ? (
              <span className="inline-flex items-center rounded-lg bg-[#F59A3A] px-2.5 py-1 text-xs font-semibold text-white">
                Substitution Cover
              </span>
            ) : null}
          </div>

          <div>
            <h2 className="font-sans text-2xl font-bold tracking-tight text-white sm:text-[1.75rem]">
              {entry.subject}
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#E7F6FC]">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <Users className="h-4 w-4 text-[#42BDE8]" aria-hidden="true" />
                <span>{entry.section}</span>
              </span>

              {entry.room ? (
                <span className="inline-flex items-center gap-1.5">
                  <DoorOpen className="h-4 w-4 text-[#42BDE8]" aria-hidden="true" />
                  <span>Room {entry.room}</span>
                </span>
              ) : null}

              <span className="inline-flex items-center gap-1.5">
                <BookOpenCheck className="h-4 w-4 text-[#42BDE8]" aria-hidden="true" />
                <span className="tabular-nums">
                  {totalPeriodsToday} {totalPeriodsToday === 1 ? "period" : "periods"} today
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-start justify-center rounded-2xl border border-white/20 bg-[#123FAE]/55 px-5 py-4 backdrop-blur-xs lg:min-w-[14rem] lg:items-end">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[#42BDE8]">
            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{entry.start_time && entry.end_time ? "Class timing (IST)" : "Period slot"}</span>
          </div>

          {entry.start_time && entry.end_time ? (
            <p className="mt-1 font-sans text-2xl font-bold tracking-tight text-white tabular-nums">
              {entry.start_time} – {entry.end_time}
            </p>
          ) : (
            <p className="mt-1 font-sans text-xl font-bold tracking-tight text-white tabular-nums">
              Period {entry.period_no}
            </p>
          )}

          <p className="mt-1 text-xs text-[#D8E3FB]">
            {bellScheduleName
              ? bellScheduleName
              : "Bell timings not configured for this wing"}
          </p>
        </div>
      </div>
    </section>
  );
}
