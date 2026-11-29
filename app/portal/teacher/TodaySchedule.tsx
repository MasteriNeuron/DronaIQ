import { CalendarDays, Clock3, DoorOpen, Users } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { getPeriodTimingStatus, type SchedulePeriodTiming } from "./api";
import type { EnrichedScheduleEntry } from "./types";

export interface TodayScheduleProps {
  entries: readonly EnrichedScheduleEntry[];
  nowHm: string;
  nextEntryKey: string | null;
  bellScheduleName: string | null;
}

const TIMING_BADGE: Record<
  Exclude<SchedulePeriodTiming, "unscheduled_time">,
  { label: string; variant: StatusBadgeVariant }
> = {
  in_progress: { label: "In progress", variant: "success" },
  upcoming: { label: "Upcoming", variant: "info" },
  completed: { label: "Completed", variant: "neutral" },
};

export function TodaySchedule({
  entries,
  nowHm,
  nextEntryKey,
  bellScheduleName,
}: TodayScheduleProps) {
  return (
    <SectionCard
      id="schedule"
      title="Today's Teaching Schedule"
      description={
        bellScheduleName
          ? `Live timetable merged with ${bellScheduleName}`
          : "Chronological period roster including substitution cover"
      }
      action={
        entries.length > 0 ? (
          <span className="inline-flex items-center rounded-lg bg-[#EEF3FF] px-2.5 py-1 text-xs font-semibold text-[#1648C7] tabular-nums">
            {entries.length} {entries.length === 1 ? "period" : "periods"}
          </span>
        ) : undefined
      }
      empty={{
        isEmpty: entries.length === 0,
        content: (
          <PortalEmptyState
            icon={<CalendarDays className="h-5 w-5 text-[#2563D9]" />}
            title="No classes scheduled for today"
            message="There are no regular timetable periods or substitution cover assignments for today."
          />
        ),
      }}
      className="rounded-[18px] border-[#E4E8F1]"
    >
      {/* Desktop structured schedule */}
      <div className="hidden space-y-2.5 md:block">
        {entries.map((entry) => {
          const timing = getPeriodTimingStatus(entry, nowHm);
          const isNext = entry.key === nextEntryKey;

          return (
            <article
              key={entry.key}
              className={`flex items-center justify-between gap-4 rounded-[14px] border px-4 py-3.5 transition ${
                isNext
                  ? "border-[#42BDE8] bg-[#E7F6FC]/70"
                  : "border-[#E4E8F1] bg-white hover:border-[#D8E3FB] hover:bg-[#F5F6FA]/60"
              }`}
            >
              <div className="flex min-w-0 items-center gap-4">
                <div
                  className={`flex h-11 w-14 shrink-0 flex-col items-center justify-center rounded-xl text-center tabular-nums ${
                    isNext
                      ? "bg-[#1648C7] text-white"
                      : "bg-[#EEF3FF] text-[#1648C7]"
                  }`}
                >
                  <span className="text-[10px] font-medium uppercase opacity-80">Pd</span>
                  <span className="text-sm font-bold leading-tight">{entry.period_no}</span>
                </div>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                      {entry.subject}
                    </h3>
                    {isNext ? (
                      <span className="inline-flex items-center rounded-md bg-[#2563D9] px-2 py-0.5 text-[11px] font-semibold text-white">
                        {timing === "in_progress" ? "Current" : "Next"}
                      </span>
                    ) : null}
                    {entry.isSubstitution ? (
                      <span className="inline-flex items-center rounded-md border border-[#F59A3A]/40 bg-[#FFF3E8] px-2 py-0.5 text-[11px] font-semibold text-[#92600A]">
                        Substitution
                      </span>
                    ) : null}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
                    <span className="inline-flex items-center gap-1 font-medium text-[#17243D]">
                      <Users className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
                      <span>{entry.section}</span>
                    </span>
                    {entry.room ? (
                      <span className="inline-flex items-center gap-1">
                        <DoorOpen className="h-3.5 w-3.5 text-[#64748B]" aria-hidden="true" />
                        <span>Room {entry.room}</span>
                      </span>
                    ) : null}
                    {entry.periodLabel ? (
                      <span>{entry.periodLabel}</span>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-3">
                {entry.start_time && entry.end_time ? (
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5F6FA] px-2.5 py-1 text-xs font-medium text-[#17243D] tabular-nums">
                    <Clock3 className="h-3.5 w-3.5 text-[#2563D9]" aria-hidden="true" />
                    <span>
                      {entry.start_time} – {entry.end_time}
                    </span>
                  </span>
                ) : null}

                {timing !== "unscheduled_time" ? (
                  <StatusBadge variant={TIMING_BADGE[timing].variant}>
                    {TIMING_BADGE[timing].label}
                  </StatusBadge>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>

      {/* Mobile vertical timeline */}
      <ol className="relative ml-3 space-y-4 border-l-2 border-[#D8E3FB] pl-5 md:hidden">
        {entries.map((entry) => {
          const timing = getPeriodTimingStatus(entry, nowHm);
          const isNext = entry.key === nextEntryKey;

          return (
            <li key={entry.key} className="relative">
              <span
                className={`absolute -left-[27px] top-3.5 flex h-3.5 w-3.5 items-center justify-center rounded-full ring-4 ring-white ${
                  isNext ? "bg-[#42BDE8]" : "bg-[#2563D9]"
                }`}
                aria-hidden="true"
              />
              <article
                className={`rounded-[16px] border p-4 ${
                  isNext
                    ? "border-[#42BDE8] bg-[#E7F6FC]/70"
                    : "border-[#E4E8F1] bg-white"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center rounded-lg bg-[#EEF3FF] px-2 py-0.5 text-xs font-semibold text-[#1648C7] tabular-nums">
                    Period {entry.period_no}
                    {entry.start_time && entry.end_time
                      ? ` · ${entry.start_time}–${entry.end_time}`
                      : ""}
                  </span>
                  {timing !== "unscheduled_time" ? (
                    <StatusBadge variant={TIMING_BADGE[timing].variant}>
                      {TIMING_BADGE[timing].label}
                    </StatusBadge>
                  ) : null}
                </div>

                <h3 className="mt-2 font-sans text-sm font-semibold text-[#17243D]">
                  {entry.subject}
                </h3>

                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                  <span className="font-medium text-[#17243D]">{entry.section}</span>
                  {entry.room ? <span>Room {entry.room}</span> : null}
                  {entry.isSubstitution ? (
                    <span className="rounded bg-[#FFF3E8] px-1.5 py-0.5 font-medium text-[#92600A]">
                      Substitution
                    </span>
                  ) : null}
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </SectionCard>
  );
}
