import { CheckCircle2, Compass, MapPin, Radio } from "lucide-react";
import { describeFeedFreshness, formatStopClockTime } from "./format";
import type { BusRouteSummary, RouteStopItem, RouteStopState } from "./types";

export interface RouteMapPanelProps {
  route: BusRouteSummary;
  selectedStopId?: string | null;
  onSelectStop?: (stop: RouteStopItem) => void;
}

const NODE_RING_CLASS: Record<RouteStopState, string> = {
  completed: "border-[#147D58] bg-[#DDF3E9] text-[#147D58]",
  current: "border-[#087F8C] bg-[#087F8C] text-white ring-4 ring-[#72D5DF]/40",
  upcoming: "border-[#E4E8F1] bg-white text-[#64748B]",
  skipped: "border-[#B7791F] bg-[#FFF2DA] text-[#B7791F]",
};

export function RouteMapPanel({
  route,
  selectedStopId,
  onSelectStop,
}: RouteMapPanelProps) {
  const orderedStops = [...route.stops].sort((a, b) => a.sequence - b.sequence);
  const freshness = describeFeedFreshness(
    route.feedFreshness,
    route.lastLocationUpdatedAt
  );

  const hasVerifiedCoordinates =
    route.feedFreshness === "fresh" &&
    typeof route.latitude === "number" &&
    Number.isFinite(route.latitude) &&
    typeof route.longitude === "number" &&
    Number.isFinite(route.longitude) &&
    Boolean(route.lastLocationUpdatedAt);

  return (
    <section
      aria-labelledby="transit-schematic-heading"
      className="rounded-3xl border border-white/80 bg-white/80 p-5 shadow-xs backdrop-blur-xl sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E8F1] pb-4">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-widest text-[#087F8C]">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Route stop sequence — schematic view</span>
          </p>
          <h2
            id="transit-schematic-heading"
            className="mt-1 text-lg font-bold text-[#17243D]"
          >
            {route.routeCode} · Ordered Stop Path
          </h2>
          <p className="mt-0.5 text-xs text-[#64748B]">
            Ordered schematic layout of scheduled stops (not a geographic street map).
          </p>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
            route.feedFreshness === "fresh"
              ? "border-[#147D58]/35 bg-[#DDF3E9] text-[#147D58]"
              : "border-[#E4E8F1] bg-[#F5F8FB] text-[#64748B]"
          }`}
        >
          <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{freshness.badgeLabel}</span>
        </span>
      </div>

      {/* Explicit Coordinate Readout ONLY if fresh + verified GPS coordinates + timestamp provided */}
      {hasVerifiedCoordinates ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#72D5DF]/50 bg-[#E5F6F7] px-4 py-3 text-xs text-[#103B46]">
          <span className="flex items-center gap-1.5 font-semibold">
            <MapPin className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
            <span>
              Verified Telemetry Point: {route.latitude?.toFixed(5)},{" "}
              {route.longitude?.toFixed(5)}
            </span>
          </span>
          <span className="font-medium text-[#0E7490]">{freshness.detailText}</span>
        </div>
      ) : (
        <div className="mt-4 rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] px-4 py-2.5 text-xs font-medium text-[#64748B]">
          {freshness.detailText}
        </div>
      )}

      {orderedStops.length === 0 ? (
        <p className="mt-4 rounded-2xl border border-[#E4E8F1] bg-white p-5 text-center text-xs text-[#64748B]">
          No ordered stops configured on this route yet.
        </p>
      ) : (
        <div className="mt-5 overflow-x-auto pb-2">
          <ol className="flex min-w-max items-start gap-2">
            {orderedStops.map((stop, idx) => {
              const isSelected = selectedStopId === stop.id;
              const isLast = idx === orderedStops.length - 1;
              return (
                <li key={stop.id} className="flex items-start">
                  <button
                    type="button"
                    onClick={() => onSelectStop?.(stop)}
                    aria-pressed={isSelected}
                    className={`flex w-36 flex-col items-start rounded-2xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087F8C] ${
                      isSelected
                        ? "border-[#087F8C] bg-[#E5F6F7] shadow-xs"
                        : "border-[#E4E8F1] bg-white hover:border-[#20A9B8]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-bold tabular-nums ${NODE_RING_CLASS[stop.state]}`}
                      >
                        {stop.state === "completed" ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          stop.sequence
                        )}
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                        {stop.state}
                      </span>
                    </div>

                    <p className="mt-2 line-clamp-2 text-xs font-bold text-[#17243D]">
                      {stop.stopName}
                    </p>
                    <p className="mt-1 text-[11px] font-medium text-[#64748B]">
                      {stop.actualTime
                        ? `Actual: ${formatStopClockTime(stop.actualTime)}`
                        : stop.estimatedTime
                          ? `Est: ${formatStopClockTime(stop.estimatedTime)}`
                          : stop.scheduledTime
                            ? `Sched: ${formatStopClockTime(stop.scheduledTime)}`
                            : "Time N/A"}
                    </p>
                  </button>

                  {!isLast ? (
                    <div
                      aria-hidden="true"
                      className="mt-6 flex w-6 shrink-0 items-center justify-center"
                    >
                      <span
                        className={`h-0.5 w-full ${
                          stop.state === "completed"
                            ? "bg-[#147D58]"
                            : "bg-[#E4E8F1]"
                        }`}
                      />
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </section>
  );
}
