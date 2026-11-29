import { CalendarDays, Megaphone } from "lucide-react";
import { PortalEmptyState } from "@/components/portal/PortalEmptyState";
import { SectionCard } from "@/components/portal/SectionCard";
import { StatusBadge, type StatusBadgeVariant } from "@/components/portal/StatusBadge";
import { formatIstDate } from "@/lib/portal/format";
import type { StudentCalendarEvent, StudentRecentAnnouncement } from "./types";

export interface StudentNoticesAndCalendarProps {
  announcements: readonly StudentRecentAnnouncement[];
  calendarEvents: readonly StudentCalendarEvent[];
  calendarUnavailableReason: string | null;
}

const PRIORITY_VARIANT: Record<
  StudentRecentAnnouncement["priority"],
  StatusBadgeVariant
> = {
  normal: "neutral",
  important: "warning",
  urgent: "danger",
};

function formatEventType(eventType: string): string {
  return eventType.replace(/_/g, " ");
}

export function StudentNoticesAndCalendar({
  announcements,
  calendarEvents,
  calendarUnavailableReason,
}: StudentNoticesAndCalendarProps) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Recent School Announcements */}
      <SectionCard
        id="notices"
        title="School Notices"
        description="Published announcements for students and whole school"
        action={
          announcements.length > 0 ? (
            <span className="inline-flex items-center rounded-full bg-[#EEF2FF] px-2.5 py-1 text-xs font-semibold text-[#4338CA] tabular-nums">
              {announcements.length} recent
            </span>
          ) : undefined
        }
        empty={{
          isEmpty: announcements.length === 0,
          content: (
            <PortalEmptyState
              icon={<Megaphone className="h-5 w-5 text-[#4338CA]" />}
              title="No school notices"
              message="Published school announcements for students will appear here."
            />
          ),
        }}
        className="rounded-[20px] border-[#EAE4DA]"
      >
        <ul className="divide-y divide-[#EAE4DA]">
          {announcements.map((item) => (
            <li
              key={item.id}
              className="flex flex-wrap items-start justify-between gap-2 py-3 first:pt-0 last:pb-0"
            >
              <div className="min-w-0">
                <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                  {item.title}
                </h3>
                <p className="mt-1 text-xs text-[#64748B]">
                  Published {formatIstDate(item.publish_at)}
                </p>
              </div>
              {item.priority !== "normal" ? (
                <StatusBadge variant={PRIORITY_VARIANT[item.priority]}>
                  {item.priority === "urgent" ? "Urgent" : "Important"}
                </StatusBadge>
              ) : (
                <StatusBadge variant="neutral" showDot={false}>
                  Notice
                </StatusBadge>
              )}
            </li>
          ))}
        </ul>
      </SectionCard>

      {/* Upcoming Holidays & School Events */}
      <SectionCard
        id="calendar"
        title="Upcoming Calendar & Holidays"
        description="Upcoming holidays and student-visible events"
        empty={{
          isEmpty: Boolean(calendarUnavailableReason) || calendarEvents.length === 0,
          content: (
            <PortalEmptyState
              icon={<CalendarDays className="h-5 w-5 text-[#15803D]" />}
              title={
                calendarUnavailableReason
                  ? "School calendar unavailable"
                  : "No upcoming events or holidays"
              }
              message={
                calendarUnavailableReason ??
                "Upcoming holidays and school events will appear here."
              }
            />
          ),
        }}
        className="rounded-[20px] border-[#EAE4DA]"
      >
        <ul className="space-y-2.5">
          {calendarEvents.map((ev) => (
            <li
              key={ev.id}
              className={`rounded-[14px] border p-3.5 ${
                ev.is_school_closed
                  ? "border-[#FED7AA] bg-[#FFF1E6]/60"
                  : "border-[#EAE4DA] bg-[#FAF7F2]/60"
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="font-sans text-sm font-semibold text-[#17243D]">
                    {ev.title}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#64748B]">
                    {formatIstDate(ev.starts_on)}
                    {ev.ends_on && ev.ends_on !== ev.starts_on
                      ? ` – ${formatIstDate(ev.ends_on)}`
                      : ""}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <StatusBadge variant="neutral" showDot={false}>
                    {formatEventType(ev.event_type)}
                  </StatusBadge>
                  {ev.is_school_closed ? (
                    <StatusBadge variant="warning">Holiday</StatusBadge>
                  ) : null}
                </div>
              </div>
              {ev.description ? (
                <p className="mt-1.5 line-clamp-2 text-xs text-[#64748B]">
                  {ev.description}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      </SectionCard>
    </div>
  );
}
