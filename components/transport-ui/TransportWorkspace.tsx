"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Bus, Clock, MapPin, RefreshCw, ShieldAlert, X } from "lucide-react";
import { BoardingEventHistory } from "./BoardingEventHistory";
import { ChildBusStatusCard } from "./ChildBusStatusCard";
import { BOARDING_STATUS_META, formatStopClockTime } from "./format";
import { RouteHeroCard } from "./RouteHeroCard";
import { RouteMapPanel } from "./RouteMapPanel";
import { RouteProgressCard } from "./RouteProgressCard";
import { RouteSelectorBar } from "./RouteSelectorBar";
import { RouteStopTimeline } from "./RouteStopTimeline";
import { TransportEmptyState } from "./TransportEmptyState";
import { TransportHeader } from "./TransportHeader";
import { TransportNoticePanel } from "./TransportNoticePanel";
import { TransportOverviewStrip } from "./TransportOverviewStrip";
import { TransportSkeleton } from "./TransportSkeleton";
import styles from "./TransportWorkspace.module.css";
import type {
  RouteStopItem,
  TransportShift,
  TransportWorkspaceProps,
} from "./types";

export function TransportWorkspace({
  viewMode = "family",
  schoolName,
  routes,
  childAssignments,
  boardingEvents = [],
  notices = [],
  selectedWardId: controlledWardId,
  onSelectWard,
  selectedRouteId: controlledRouteId,
  onSelectRoute,
  selectedShift: controlledShift,
  onSelectShift,
  onRefresh,
  isRefreshing = false,
  isLoading = false,
  errorMessage = null,
  staleErrorMessage = null,
  authState = "ok",
  onRetry,
  showFleetStaffMetadata = false,
  className = "",
}: TransportWorkspaceProps) {
  const [uncontrolledWardId, setUncontrolledWardId] = useState<string>(
    childAssignments[0]?.studentId ?? ""
  );
  const [uncontrolledShift, setUncontrolledShift] = useState<TransportShift>(
    routes[0]?.shift ?? "morning_pickup"
  );
  const [uncontrolledRouteId, setUncontrolledRouteId] = useState<string>(
    routes[0]?.id ?? ""
  );
  const [inspectedStop, setInspectedStop] = useState<RouteStopItem | null>(null);

  const effectiveWardId =
    controlledWardId !== undefined ? controlledWardId : uncontrolledWardId;
  const activeAssignment =
    childAssignments.find((a) => a.studentId === effectiveWardId) ??
    childAssignments[0] ??
    null;

  const effectiveShift =
    controlledShift !== undefined ? controlledShift : uncontrolledShift;

  // Routes matching active shift first (or all routes if shift yields none)
  const shiftMatchingRoutes = routes.filter((r) => r.shift === effectiveShift);
  const selectableRoutes =
    shiftMatchingRoutes.length > 0 ? shiftMatchingRoutes : routes;

  const preferredWardRouteId =
    viewMode === "family" && activeAssignment
      ? effectiveShift === "afternoon_drop"
        ? activeAssignment.afternoonRouteId ?? activeAssignment.routeId
        : activeAssignment.morningRouteId ?? activeAssignment.routeId
      : null;

  const effectiveRouteId =
    controlledRouteId !== undefined ? controlledRouteId : uncontrolledRouteId;

  const activeRoute =
    (preferredWardRouteId
      ? selectableRoutes.find((r) => r.id === preferredWardRouteId)
      : undefined) ??
    selectableRoutes.find((r) => r.id === effectiveRouteId) ??
    routes.find((r) => r.id === preferredWardRouteId) ??
    selectableRoutes[0] ??
    routes[0] ??
    null;

  function handleSelectWard(studentId: string) {
    setInspectedStop(null);
    if (controlledWardId === undefined) {
      setUncontrolledWardId(studentId);
    }
    onSelectWard?.(studentId);
  }

  function handleSelectShift(shift: TransportShift) {
    setInspectedStop(null);
    if (controlledShift === undefined) {
      setUncontrolledShift(shift);
    }
    onSelectShift?.(shift);
  }

  function handleSelectRoute(routeId: string) {
    setInspectedStop(null);
    if (controlledRouteId === undefined) {
      setUncontrolledRouteId(routeId);
    }
    onSelectRoute?.(routeId);
  }

  if (authState === "unauthorized") {
    return (
      <div
        className={`rounded-3xl border border-[#E4E8F1] bg-white p-8 text-center shadow-xs ${className}`}
      >
        <ShieldAlert
          className="mx-auto h-8 w-8 text-[#087F8C]"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-lg font-bold text-[#17243D]">Session Expired</h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Your school session has expired. Sign in to view student transport details.
        </p>
        <Link
          href="/login"
          className="mt-5 inline-flex items-center rounded-full bg-[#087F8C] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#103B46]"
        >
          Sign In to Portal
        </Link>
      </div>
    );
  }

  if (authState === "forbidden") {
    return (
      <div
        className={`rounded-3xl border border-[#B42336]/30 bg-[#FCE9E5]/60 p-8 text-center ${className}`}
      >
        <ShieldAlert
          className="mx-auto h-8 w-8 text-[#B42336]"
          aria-hidden="true"
        />
        <h2 className="mt-3 text-lg font-bold text-[#17243D]">
          Access Not Permitted
        </h2>
        <p className="mt-1.5 text-sm text-[#64748B]">
          Your role does not permit viewing these school transport records.
        </p>
      </div>
    );
  }

  const highlightedStopName =
    viewMode === "family" && activeAssignment
      ? effectiveShift === "afternoon_drop"
        ? activeAssignment.afternoonStopName
        : activeAssignment.morningStopName
      : null;

  const scopedEvents = activeAssignment
    ? boardingEvents.filter((evt) => evt.studentId === activeAssignment.studentId)
    : [];

  const scopedNotices = notices.filter((notice) => {
    if (viewMode === "family" && activeAssignment) {
      if (notice.studentId && notice.studentId !== activeAssignment.studentId) {
        return false;
      }
      if (
        notice.routeId &&
        activeRoute &&
        notice.routeId !== activeRoute.id
      ) {
        return false;
      }
    } else if (viewMode === "operations" && activeRoute) {
      if (notice.routeId && notice.routeId !== activeRoute.id) {
        return false;
      }
    }
    return true;
  });

  const drawerStop =
    inspectedStop &&
    activeRoute &&
    activeRoute.stops.some((s) => s.id === inspectedStop.id)
      ? inspectedStop
      : null;

  return (
    <div
      className={`${styles.cloudAtmosphere} space-y-6 rounded-3xl bg-[#F5F8FB] p-4 text-[#17243D] sm:p-6 ${className}`}
    >
      <TransportHeader
        viewMode={viewMode}
        schoolName={schoolName}
        selectedWardName={activeAssignment?.studentName}
        selectedShift={effectiveShift}
        customShiftLabel={activeRoute?.customShiftLabel}
        onRefresh={onRefresh}
        isRefreshing={isRefreshing}
      />

      {staleErrorMessage ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#B7791F]/35 bg-[#FFF2DA] px-5 py-3.5 text-xs font-semibold text-[#B7791F]"
        >
          <span>
            Showing last verified transport snapshot ({staleErrorMessage}). Feed is not live.
          </span>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-[#17243D]"
            >
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry</span>
            </button>
          ) : null}
        </div>
      ) : null}

      {isLoading ? (
        <TransportSkeleton />
      ) : errorMessage && routes.length === 0 && childAssignments.length === 0 ? (
        <div
          role="alert"
          className="rounded-3xl border border-[#B42336]/35 bg-white p-8 text-center shadow-xs"
        >
          <AlertCircle
            className="mx-auto h-8 w-8 text-[#B42336]"
            aria-hidden="true"
          />
          <h2 className="mt-3 text-lg font-bold text-[#17243D]">
            Unable to Load Transport Details
          </h2>
          <p className="mt-1.5 text-sm text-[#64748B]">{errorMessage}</p>
          {onRetry ? (
            <button
              type="button"
              onClick={onRetry}
              className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-[#087F8C] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#103B46]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Retry</span>
            </button>
          ) : null}
        </div>
      ) : viewMode === "family" && childAssignments.length === 0 ? (
        <TransportEmptyState
          title="No transport assignment is available for this child."
          message="No student bus route or pickup stop has been assigned in this view yet."
          onRetry={onRetry}
        />
      ) : (
        <>
          {viewMode === "family" ? (
            <ChildBusStatusCard
              assignments={childAssignments}
              selectedAssignment={activeAssignment}
              assignedRoute={activeRoute}
              onSelectWard={handleSelectWard}
            />
          ) : null}

          {routes.length === 0 || !activeRoute ? (
            <TransportEmptyState
              title="No routes are available in this view."
              message={
                viewMode === "family" && activeAssignment
                  ? `No active route details were returned for ${activeAssignment.studentName}.`
                  : "School bus route schedules and telemetry records will appear here once published."
              }
              icon={<Bus className="h-5 w-5" aria-hidden="true" />}
              onRetry={onRetry}
            />
          ) : (
            <>
              <RouteSelectorBar
                viewMode={viewMode}
                routes={selectableRoutes}
                selectedRouteId={activeRoute.id}
                selectedShift={effectiveShift}
                onSelectRoute={handleSelectRoute}
                onSelectShift={handleSelectShift}
              />

              <RouteHeroCard
                viewMode={viewMode}
                route={activeRoute}
                boardingLabel={
                  activeAssignment
                    ? (BOARDING_STATUS_META[activeAssignment.boardingStatus]?.label ??
                        "Unconfirmed Status")
                    : null
                }
              />

              <TransportOverviewStrip
                viewMode={viewMode}
                route={activeRoute}
                showFleetStaffMetadata={showFleetStaffMetadata}
              />

              <RouteMapPanel
                route={activeRoute}
                selectedStopId={drawerStop?.id}
                onSelectStop={setInspectedStop}
              />

              <div className="grid gap-6 lg:grid-cols-12">
                <div className="lg:col-span-7">
                  <RouteStopTimeline
                    stops={activeRoute.stops}
                    highlightedStopName={highlightedStopName}
                    selectedStopId={drawerStop?.id}
                    onSelectStop={setInspectedStop}
                  />
                </div>

                <div className="space-y-6 lg:col-span-5">
                  {viewMode === "family" ? (
                    <BoardingEventHistory
                      studentName={activeAssignment?.studentName}
                      events={scopedEvents}
                    />
                  ) : (
                    <RouteProgressCard route={activeRoute} />
                  )}

                  <TransportNoticePanel
                    viewMode={viewMode}
                    notices={scopedNotices}
                    feedFreshness={activeRoute.feedFreshness}
                    lastLocationUpdatedAt={activeRoute.lastLocationUpdatedAt}
                  />
                </div>
              </div>
            </>
          )}
        </>
      )}

      {drawerStop ? (
        <StopInspectorDrawer
          key={drawerStop.id}
          stop={drawerStop}
          routeCode={activeRoute?.routeCode ?? ""}
          onClose={() => setInspectedStop(null)}
        />
      ) : null}
    </div>
  );
}

function StopInspectorDrawer({
  stop,
  routeCode,
  onClose,
}: {
  stop: RouteStopItem;
  routeCode: string;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="transit-stop-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-[#103B46]/45 backdrop-blur-xs"
    >
      <div
        className={`${styles.drawerSlide} flex h-full w-full max-w-md flex-col bg-white shadow-2xl`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-[#E4E8F1] bg-white/85 px-6 py-4 backdrop-blur-xl">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#087F8C]">
              {routeCode} · Stop #{stop.sequence}
            </p>
            <h2
              id="transit-stop-drawer-title"
              className="mt-1 text-lg font-bold text-[#17243D]"
            >
              {stop.stopName}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close stop details drawer"
            className="rounded-full border border-[#E4E8F1] bg-white p-2 text-[#17243D] transition hover:bg-[#E5F6F7]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
          <dl className="space-y-3 rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-4 text-xs">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[#64748B]">Stop State</dt>
              <dd className="font-bold uppercase text-[#17243D]">{stop.state}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="flex items-center gap-1 text-[#64748B]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Scheduled Time</span>
              </dt>
              <dd className="font-semibold text-[#17243D] tabular-nums">
                {formatStopClockTime(stop.scheduledTime)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[#64748B]">Actual Arrival / Departure</dt>
              <dd className="font-semibold text-[#147D58] tabular-nums">
                {formatStopClockTime(stop.actualTime)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-[#64748B]">Estimated Arrival</dt>
              <dd className="font-semibold text-[#0E7490] tabular-nums">
                {formatStopClockTime(stop.estimatedTime)}
              </dd>
            </div>
          </dl>

          {typeof stop.latitude === "number" &&
          Number.isFinite(stop.latitude) &&
          typeof stop.longitude === "number" &&
          Number.isFinite(stop.longitude) ? (
            <div className="rounded-2xl border border-[#E4E8F1] bg-white p-4 text-xs">
              <p className="flex items-center gap-1.5 font-semibold text-[#17243D]">
                <MapPin className="h-3.5 w-3.5 text-[#087F8C]" aria-hidden="true" />
                <span>Registered Stop Coordinates</span>
              </p>
              <p className="mt-1 font-mono text-[11px] text-[#64748B]">
                {stop.latitude.toFixed(5)}, {stop.longitude.toFixed(5)}
              </p>
            </div>
          ) : null}

          {stop.note?.trim() ? (
            <div className="rounded-2xl border border-[#E4E8F1] bg-white p-4 text-xs leading-relaxed text-[#64748B]">
              {stop.note.trim()}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
