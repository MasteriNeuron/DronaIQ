import { AlertCircle, CheckCircle2, Clock, MapPin } from "lucide-react";
import { formatStopClockTime } from "./format";
import type { RouteStopItem, RouteStopState } from "./types";

export interface RouteStopTimelineProps {
  stops: readonly RouteStopItem[];
  highlightedStopName?: string | null;
  selectedStopId?: string | null;
  onSelectStop?: (stop: RouteStopItem) => void;
}

const STOP_STATE_BADGE: Record<
  RouteStopState,
  { label: string; dotClass: string; badgeClass: string }
> = {
  completed: {
    label: "Completed",
    dotClass: "border-[#147D58] bg-[#DDF3E9] text-[#147D58]",
    badgeClass: "border-[#147D58]/35 bg-[#DDF3E9] text-[#147D58]",
  },
  current: {
    label: "Current Stop",
    dotClass: "border-[#087F8C] bg-[#087F8C] text-white",
    badgeClass: "border-[#087F8C]/40 bg-[#E5F6F7] text-[#103B46]",
  },
  upcoming: {
    label: "Upcoming",
    dotClass: "border-[#E4E8F1] bg-[#F5F8FB] text-[#64748B]",
    badgeClass: "border-[#E4E8F1] bg-[#F5F8FB] text-[#64748B]",
  },
  skipped: {
    label: "Skipped",
    dotClass: "border-[#B7791F] bg-[#FFF2DA] text-[#B7791F]",
    badgeClass: "border-[#B7791F]/35 bg-[#FFF2DA] text-[#B7791F]",
  },
};

export function RouteStopTimeline({
  stops,
  highlightedStopName,
  selectedStopId,
  onSelectStop,
}: RouteStopTimelineProps) {
  const ordered = [...stops].sort((a, b) => a.sequence - b.sequence);
  const normalizedTarget = highlightedStopName?.trim().toLowerCase() ?? "";

  return (
    <section
      aria-labelledby="transit-timeline-heading"
      className="rounded-3xl border border-[#E4E8F1] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="border-b border-[#E4E8F1] pb-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#087F8C]">
          Stop Schedule
        </p>
        <h2
          id="transit-timeline-heading"
          className="mt-1 text-xl font-bold tracking-tight text-[#17243D]"
        >
          Route Stop Timeline
        </h2>
        <p className="mt-0.5 text-xs text-[#64748B]">
          Scheduled, actual, and estimated stop timings are labelled separately for clarity.
        </p>
      </div>

      {ordered.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-7 text-center">
          <MapPin className="mx-auto h-7 w-7 text-[#64748B]" aria-hidden="true" />
          <p className="mt-2 text-sm font-bold text-[#17243D]">
            No route stops available
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            Stop sequences and scheduled timings will display here once published.
          </p>
        </div>
      ) : (
        <ol className="mt-5 space-y-3">
          {ordered.map((stop, idx) => {
            const meta = STOP_STATE_BADGE[stop.state];
            const isAssignedStop =
              Boolean(normalizedTarget) &&
              stop.stopName.trim().toLowerCase() === normalizedTarget;
            const isSelected = selectedStopId === stop.id;
            const isLast = idx === ordered.length - 1;

            return (
              <li key={stop.id} className="relative flex items-stretch gap-3.5">
                {/* Vertical connector column */}
                <div className="flex flex-col items-center">
                  <span
                    className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold tabular-nums ${meta.dotClass}`}
                  >
                    {stop.state === "completed" ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : stop.state === "skipped" ? (
                      <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      stop.sequence
                    )}
                  </span>
                  {!isLast ? (
                    <span
                      aria-hidden="true"
                      className={`my-1 w-0.5 flex-1 ${
                        stop.state === "completed" ? "bg-[#147D58]/40" : "bg-[#E4E8F1]"
                      }`}
                    />
                  ) : null}
                </div>

                {/* Solid stop card */}
                <button
                  type="button"
                  onClick={() => onSelectStop?.(stop)}
                  className={`mb-2 flex-1 rounded-2xl border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087F8C] ${
                    isSelected
                      ? "border-[#087F8C] bg-[#E5F6F7]/50"
                      : isAssignedStop
                        ? "border-[#20A9B8] bg-[#E5F6F7]/30"
                        : "border-[#E4E8F1] bg-white hover:border-[#20A9B8]/60"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#17243D]">
                        {stop.stopName}
                      </span>
                      {isAssignedStop ? (
                        <span className="rounded-full bg-[#103B46] px-2.5 py-0.5 text-[10px] font-semibold text-white">
                          Assigned Stop
                        </span>
                      ) : null}
                    </div>

                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                    >
                      <span>{meta.label}</span>
                    </span>
                  </div>

                  {/* Distinct Scheduled / Actual / Estimated timings */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#64748B]">
                    {stop.scheduledTime ? (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" aria-hidden="true" />
                        Scheduled:{" "}
                        <strong className="font-semibold text-[#17243D] tabular-nums">
                          {formatStopClockTime(stop.scheduledTime)}
                        </strong>
                      </span>
                    ) : null}
                    {stop.actualTime ? (
                      <span className="inline-flex items-center gap-1 text-[#147D58]">
                        Actual:{" "}
                        <strong className="font-semibold tabular-nums">
                          {formatStopClockTime(stop.actualTime)}
                        </strong>
                      </span>
                    ) : null}
                    {stop.estimatedTime ? (
                      <span className="inline-flex items-center gap-1 text-[#0E7490]">
                        Estimated:{" "}
                        <strong className="font-semibold tabular-nums">
                          {formatStopClockTime(stop.estimatedTime)}
                        </strong>
                      </span>
                    ) : null}
                  </div>

                  {stop.note?.trim() ? (
                    <p className="mt-2 text-xs text-[#64748B]">{stop.note.trim()}</p>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
