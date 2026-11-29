import { Activity, Bus, Radio } from "lucide-react";
import { describeFeedFreshness } from "./format";
import type { BusRouteSummary } from "./types";

export interface RouteProgressCardProps {
  route: BusRouteSummary;
}

export function RouteProgressCard({ route }: RouteProgressCardProps) {
  const freshness = describeFeedFreshness(
    route.feedFreshness,
    route.lastLocationUpdatedAt
  );
  const completedCount = route.stops.filter((s) => s.state === "completed").length;
  const totalCount = route.totalStopsCount ?? route.stops.length;

  return (
    <article
      aria-labelledby="transit-progress-heading"
      className="rounded-3xl border border-[#E4E8F1] bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E4E8F1] pb-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#087F8C]">
            Trip State
          </p>
          <h2
            id="transit-progress-heading"
            className="mt-1 flex items-center gap-2 text-lg font-bold text-[#17243D]"
          >
            <Activity className="h-4 w-4 text-[#087F8C]" aria-hidden="true" />
            <span>Route Execution Summary</span>
          </h2>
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

      <dl className="mt-4 grid gap-3 sm:grid-cols-3 text-xs">
        <div className="rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-3.5">
          <dt className="font-medium text-[#64748B]">Stops Marked Completed</dt>
          <dd className="mt-1 text-base font-bold text-[#17243D] tabular-nums">
            {totalCount > 0 ? `${completedCount} of ${totalCount} stops` : "—"}
          </dd>
        </div>

        <div className="rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-3.5">
          <dt className="font-medium text-[#64748B]">Current Reported Stop</dt>
          <dd className="mt-1 text-sm font-bold text-[#17243D]">
            {route.currentStopName?.trim() || "Not reported"}
          </dd>
        </div>

        <div className="rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-3.5">
          <dt className="font-medium text-[#64748B]">Route &amp; Vehicle</dt>
          <dd className="mt-1 flex items-center gap-1.5 text-sm font-bold text-[#17243D]">
            <Bus className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
            <span>{route.vehicleLabel?.trim() || route.routeCode}</span>
          </dd>
        </div>
      </dl>

      {route.operationalNotes?.trim() ? (
        <p className="mt-4 rounded-2xl border border-[#E4E8F1] bg-white p-3.5 text-xs leading-relaxed text-[#64748B]">
          {route.operationalNotes.trim()}
        </p>
      ) : null}
    </article>
  );
}
