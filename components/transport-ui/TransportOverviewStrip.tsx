import { Bus, Clock, MapPin, Radio, ShieldCheck, UserCheck } from "lucide-react";
import { describeFeedFreshness, formatIstDateTime } from "./format";
import type { BusRouteSummary, TransportViewMode } from "./types";

export interface TransportOverviewStripProps {
  viewMode: TransportViewMode;
  route: BusRouteSummary;
  showFleetStaffMetadata?: boolean;
}

export function TransportOverviewStrip({
  viewMode,
  route,
  showFleetStaffMetadata = false,
}: TransportOverviewStripProps) {
  const freshness = describeFeedFreshness(
    route.feedFreshness,
    route.lastLocationUpdatedAt
  );
  const stopsCount = route.totalStopsCount ?? route.stops.length;

  const canShowFleetCrew =
    viewMode === "operations" &&
    showFleetStaffMetadata &&
    Boolean(
      route.driverName?.trim() ||
        route.attendantName?.trim() ||
        route.contractorName?.trim()
    );

  return (
    <section
      aria-label="Route summary metrics"
      className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4"
    >
      {/* 1. Route & Stops */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">Ordered Stops</p>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#E5F6F7] text-[#087F8C]">
            <MapPin className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2.5 text-2xl font-bold text-[#17243D] tabular-nums">
          {stopsCount}
        </p>
        <p className="mt-1 text-xs text-[#64748B]">
          {route.currentStopName?.trim()
            ? `Current stop: ${route.currentStopName.trim()}`
            : "Current stop not reported"}
        </p>
      </article>

      {/* 2. Feed Freshness */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">Telemetry Feed</p>
          <span
            className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
              route.feedFreshness === "fresh"
                ? "bg-[#DDF3E9] text-[#147D58]"
                : "bg-[#F5F8FB] text-[#64748B]"
            }`}
          >
            <Radio className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2.5 text-base font-bold text-[#17243D]">
          {freshness.badgeLabel}
        </p>
        <p className="mt-1 text-xs text-[#64748B]">{freshness.detailText}</p>
      </article>

      {/* 3. Schedule / Delay */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">Schedule Status</p>
          <span
            className={`inline-flex h-8 w-8 items-center justify-center rounded-xl ${
              typeof route.delayMinutes === "number" && route.delayMinutes > 0
                ? "bg-[#FFF2DA] text-[#B7791F]"
                : "bg-[#DDEBFA] text-[#17243D]"
            }`}
          >
            <Clock className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <p className="mt-2.5 text-base font-bold text-[#17243D]">
          {typeof route.delayMinutes === "number" && route.delayMinutes > 0
            ? `${route.delayMinutes} min delay reported`
            : route.activeTripVerified
              ? "Active schedule running"
              : "Scheduled timetable"}
        </p>
        <p className="mt-1 text-xs text-[#64748B]">
          {route.lastLocationUpdatedAt
            ? `Updated ${formatIstDateTime(route.lastLocationUpdatedAt)}`
            : "Times displayed in IST"}
        </p>
      </article>

      {/* 4. Vehicle / Authorised Crew */}
      <article className="rounded-2xl border border-[#E4E8F1] bg-white p-4 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-semibold text-[#64748B]">
            {canShowFleetCrew ? "Vehicle & Authorised Crew" : "Assigned Vehicle"}
          </p>
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#F1EAFE] text-[#17243D]">
            {canShowFleetCrew ? (
              <UserCheck className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Bus className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </div>
        <p className="mt-2.5 text-base font-bold text-[#17243D]">
          {route.vehicleLabel?.trim() || "Vehicle unassigned"}
        </p>
        <div className="mt-1 space-y-0.5 text-xs text-[#64748B]">
          {viewMode === "operations" && route.vehicleRegNo?.trim() ? (
            <p className="font-mono text-[11px] text-[#17243D]">
              Reg: {route.vehicleRegNo.trim()}
            </p>
          ) : null}
          {canShowFleetCrew ? (
            <p className="flex items-center gap-1">
              <ShieldCheck className="h-3 w-3 shrink-0 text-[#087F8C]" aria-hidden="true" />
              <span className="truncate">
                {[
                  route.driverName?.trim() ? `Driver: ${route.driverName.trim()}` : null,
                  route.attendantName?.trim()
                    ? `Attendant: ${route.attendantName.trim()}`
                    : null,
                  route.staffPhoneLast4?.trim()
                    ? `••${route.staffPhoneLast4.trim()}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </p>
          ) : (
            <p>Authorised school route vehicle</p>
          )}
        </div>
      </article>
    </section>
  );
}
