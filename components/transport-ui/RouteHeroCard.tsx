import { AlertTriangle, Bus, Clock, MapPin, Radio } from "lucide-react";
import { describeFeedFreshness, SHIFT_LABEL } from "./format";
import styles from "./TransportWorkspace.module.css";
import type { BusRouteSummary, TransportViewMode } from "./types";

export interface RouteHeroCardProps {
  viewMode: TransportViewMode;
  route: BusRouteSummary;
  boardingLabel?: string | null;
}

export function RouteHeroCard({
  viewMode,
  route,
  boardingLabel,
}: RouteHeroCardProps) {
  const freshness = describeFeedFreshness(
    route.feedFreshness,
    route.lastLocationUpdatedAt
  );
  const shiftLabel =
    route.shift === "custom" && route.customShiftLabel?.trim()
      ? route.customShiftLabel.trim()
      : SHIFT_LABEL[route.shift];

  const hasDelay = typeof route.delayMinutes === "number" && route.delayMinutes > 0;
  const showActivePulse =
    freshness.isLivePulseAllowed && route.activeTripVerified === true;

  return (
    <section
      aria-labelledby="transit-route-hero-heading"
      className={`${styles.oceanHero} ${styles.cardEnter} relative overflow-hidden rounded-3xl p-6 text-white shadow-xl shadow-[#103B46]/20 sm:p-8`}
    >
      <div className="grid gap-6 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-xs font-semibold text-white backdrop-blur-md">
              <Bus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{route.routeCode}</span>
            </span>
            <span className="inline-flex items-center rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-semibold text-[#E5F6F7]">
              {shiftLabel}
            </span>
            {hasDelay ? (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#B7791F]/50 bg-[#FFF2DA] px-3 py-1 text-xs font-semibold text-[#B7791F]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{route.delayMinutes} min delay</span>
              </span>
            ) : null}
          </div>

          <h2
            id="transit-route-hero-heading"
            className="mt-4 text-2xl font-bold tracking-tight text-white sm:text-3xl"
          >
            {route.routeName}
          </h2>

          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#E5F6F7]">
            {route.vehicleLabel?.trim() ? (
              <span>Vehicle: {route.vehicleLabel.trim()}</span>
            ) : null}
            {viewMode === "family" && boardingLabel ? (
              <span>Status: {boardingLabel}</span>
            ) : null}
            {route.currentStopName?.trim() ? (
              <span>Current stop: {route.currentStopName.trim()}</span>
            ) : null}
          </div>
        </div>

        {/* Right Frosted Telemetry & Location Card */}
        <div className="lg:col-span-5">
          <div className="rounded-2xl border border-white/30 bg-white/85 p-5 text-[#17243D] shadow-sm backdrop-blur-xl">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                  route.feedFreshness === "fresh"
                    ? "border-[#147D58]/35 bg-[#DDF3E9] text-[#147D58]"
                    : "border-[#E4E8F1] bg-[#F5F8FB] text-[#64748B]"
                }`}
              >
                {showActivePulse ? (
                  <span
                    aria-hidden="true"
                    className={`${styles.livePulseDot} h-2 w-2 rounded-full bg-[#147D58]`}
                  />
                ) : (
                  <Radio className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{freshness.badgeLabel}</span>
              </span>
            </div>

            <div className="mt-3.5 space-y-2 text-xs">
              <p className="flex items-start gap-2 font-semibold text-[#17243D]">
                <Clock
                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#087F8C]"
                  aria-hidden="true"
                />
                <span>{freshness.detailText}</span>
              </p>

              {route.feedFreshness === "fresh" && route.locationLabel?.trim() ? (
                <p className="flex items-start gap-2 text-[#64748B]">
                  <MapPin
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#087F8C]"
                    aria-hidden="true"
                  />
                  <span>Last verified point: {route.locationLabel.trim()}</span>
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
