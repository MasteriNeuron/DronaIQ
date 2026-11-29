"use client";

import { useCallback, useEffect, useState } from "react";
import { Bus, RefreshCw, ShieldAlert } from "lucide-react";
import { BoardingEventHistory } from "./BoardingEventHistory";
import { RouteStopTimeline } from "./RouteStopTimeline";
import { TransportNoticePanel } from "./TransportNoticePanel";
import type { BoardingEventRecord, RouteStopItem, TransportNoticeItem } from "./types";
import { PortalShell } from "@/components/portal/PortalShell";
import { PARENT_NAV } from "@/components/portal-nav/parentNav";
import { WorkspaceSwitcher } from "@/components/portal-nav/WorkspaceSwitcher";
import { PortalApiError, portalFetchJson } from "@/lib/portal/api";
import type { ParentTransportChild, ParentTransportSummary } from "@/lib/modules/transport-operations/types";

function tripFreshness(child: ParentTransportChild): string {
  const trip = child.route?.trip;
  if (!trip) return "No live trip";
  if (trip.status === "scheduled") return "Trip scheduled";
  if (!trip.last_ping_at) return "Trip in progress · no progress update yet";
  const ageMinutes = Math.max(0, Math.floor((Date.now() - Date.parse(trip.last_ping_at)) / 60_000));
  if (ageMinutes < 5) return "Live · updated just now";
  return `Updated ${ageMinutes} min ago`;
}

function stopTimeline(child: ParentTransportChild): RouteStopItem[] {
  const route = child.route;
  if (!route) return [];
  const trip = route.trip;
  const lastIndex = trip ? route.stops.findIndex((stop) => stop.id === trip.last_stop_id) : -1;
  return route.stops.map((stop, index) => ({
    id: stop.id,
    sequence: stop.stop_order,
    stopName: stop.name,
    scheduledTime: trip?.direction === "drop" ? stop.scheduled_drop_time : stop.scheduled_pickup_time,
    state: index < lastIndex ? "completed" : index === lastIndex ? "current" : "upcoming",
  }));
}

function eventHistory(child: ParentTransportChild): BoardingEventRecord[] {
  const event = child.latest_event;
  if (!event) return [];
  const status = event.event_type === "boarded" ? "boarded" : event.event_type === "alighted" ? "dropped_off" : "absent";
  const label = event.event_type === "boarded" ? "Student boarded" : event.event_type === "alighted" ? "Student alighted" : "Student marked absent";
  return [{
    id: event.id,
    studentId: child.student_id,
    label,
    status,
    confirmed: true,
    timestampIso: event.recorded_at,
    sourceLabel: "Authorised school staff",
    stopName: event.stop_name,
  }];
}

export function ParentTransportTracker({ tenantId, schoolName }: { tenantId: string; schoolName: string }) {
  const [summary, setSummary] = useState<ParentTransportSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await portalFetchJson<ParentTransportSummary>("/api/v1/transport/parent/summary", { tenantId });
      setSummary(data);
      setError(null);
    } catch (e) {
      setError(e instanceof PortalApiError ? e.message : "Transport details could not be loaded.");
      if (!quiet) setSummary(null);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const noticeRows = summary?.notices ?? [];
  return (
    <PortalShell
      roleLabel="Parent"
      workspaceTitle="School Transport"
      schoolName={schoolName}
      navGroups={PARENT_NAV}
      homeHref="/portal/parent"
      headerSlot={<WorkspaceSwitcher activeWorkspace="parent" role="parent" schoolName={schoolName} />}
      drawerSlot={<WorkspaceSwitcher activeWorkspace="parent" role="parent" schoolName={schoolName} variant="panel" />}
    >
      <div className="space-y-6">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#E4E8F1] bg-white p-5">
          <div className="flex items-start gap-3">
            <span className="rounded-2xl bg-[#E5F6F7] p-3 text-[#087F8C]"><Bus className="h-5 w-5" aria-hidden="true" /></span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-[#087F8C]">Child transport tracker</p>
              <h1 className="mt-1 text-xl font-bold text-[#17243D]">{schoolName}</h1>
              <p className="mt-1 text-sm text-[#64748B]">Trip updates and boarding confirmations are shown only for children linked to your account.</p>
            </div>
          </div>
          <button type="button" onClick={() => void load(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#17243D] disabled:opacity-60">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />{refreshing ? "Refreshing…" : "Refresh"}
          </button>
        </header>

        {error ? <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</div> : null}
        {loading ? <p role="status" className="rounded-2xl border border-[#E4E8F1] bg-white p-6 text-sm text-[#64748B]">Loading linked-child transport details…</p> : null}

        {!loading && summary && summary.children.length === 0 ? (
          <div className="rounded-3xl border border-[#E4E8F1] bg-white p-8 text-center">
            <Bus className="mx-auto h-8 w-8 text-[#64748B]" aria-hidden="true" />
            <h2 className="mt-3 text-lg font-bold text-[#17243D]">No linked children found</h2>
            <p className="mt-1 text-sm text-[#64748B]">Contact the school office if this does not look right.</p>
          </div>
        ) : null}

        {summary?.children.map((child) => {
          const route = child.route;
          const relevantNotices: TransportNoticeItem[] = noticeRows
            .filter((item) => item.route_id === null || item.route_id === child.assignment?.route_id)
            .map((item) => ({
              id: item.id,
              routeId: item.route_id,
              category: item.severity === "delay" ? "delay" : "announcement",
              severity: item.severity === "urgent" ? "exception" : item.severity === "delay" ? "attention" : "info",
              title: item.title,
              message: item.body,
              timestampIso: item.created_at,
            }));
          const trip = route?.trip;
          return (
            <section key={child.student_id} aria-labelledby={`transport-child-${child.student_id}`} className="space-y-4 rounded-3xl border border-[#E4E8F1] bg-[#F5F8FB] p-4 sm:p-6">
              <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl bg-white p-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-widest text-[#087F8C]">Linked child</p>
                  <h2 id={`transport-child-${child.student_id}`} className="mt-1 text-xl font-bold text-[#17243D]">{child.student_name}</h2>
                  {child.class_name ? <p className="mt-0.5 text-sm text-[#64748B]">{child.class_name}</p> : null}
                </div>
                <div className="rounded-xl border border-[#E4E8F1] bg-[#F5F8FB] px-4 py-3">
                  <p className="text-xs font-semibold text-[#64748B]">Trip freshness</p>
                  <p className="mt-1 text-sm font-bold text-[#17243D]">{tripFreshness(child)}</p>
                  {trip?.last_ping_at ? <p className="mt-1 text-xs text-[#64748B]">Last progress update: {new Date(trip.last_ping_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p> : null}
                </div>
              </header>

              {child.assignment && route ? (
                <>
                  <dl className="grid gap-3 rounded-2xl bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div><dt className="text-xs text-[#64748B]">Assigned route</dt><dd className="mt-1 text-sm font-bold text-[#17243D]">{child.assignment.route_code} · {child.assignment.route_name}</dd></div>
                    <div><dt className="text-xs text-[#64748B]">Vehicle</dt><dd className="mt-1 text-sm font-bold text-[#17243D]">{child.assignment.vehicle_reg_no ?? "Not assigned"}</dd></div>
                    <div><dt className="text-xs text-[#64748B]">Pickup stop</dt><dd className="mt-1 text-sm font-bold text-[#17243D]">{child.assignment.pickup_stop_name}</dd></div>
                    <div><dt className="text-xs text-[#64748B]">Drop stop</dt><dd className="mt-1 text-sm font-bold text-[#17243D]">{child.assignment.drop_stop_name}</dd></div>
                  </dl>
                  {trip ? <p className="rounded-xl border border-[#E4E8F1] bg-white px-4 py-3 text-sm text-[#17243D]">
                    Trip status: <strong>{trip.status.replace("_", " ")}</strong>
                    {trip.delay_minutes !== null ? ` · Reported delay: ${trip.delay_minutes} min` : ""}
                    {trip.freshness_note ? ` · ${trip.freshness_note}` : ""}
                  </p> : <p className="rounded-xl border border-[#E4E8F1] bg-white px-4 py-3 text-sm text-[#64748B]">No live trip is currently available for this assigned route.</p>}
                  <div className="grid gap-4 lg:grid-cols-2">
                    <RouteStopTimeline
                      stops={stopTimeline(child)}
                      highlightedStopName={trip?.direction === "drop" ? child.assignment.drop_stop_name : child.assignment.pickup_stop_name}
                    />
                    <BoardingEventHistory studentName={child.student_name} events={eventHistory(child)} />
                  </div>
                  <TransportNoticePanel viewMode="family" notices={relevantNotices} />
                </>
              ) : (
                <div className="rounded-2xl border border-[#E4E8F1] bg-white p-5 text-sm text-[#64748B]">No active transport assignment is currently recorded for this child.</div>
              )}
            </section>
          );
        })}
      </div>
    </PortalShell>
  );
}
