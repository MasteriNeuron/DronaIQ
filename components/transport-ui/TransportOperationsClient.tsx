"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Check, ChevronDown, ChevronUp, CircleStop, Plus, RefreshCw, Save, Send, Trash2, UserRoundCheck } from "lucide-react";
import { TransportWorkspace } from "./TransportWorkspace";
import type { BusRouteSummary, RouteStopItem } from "./types";
import { portalFetchJson, PortalApiError } from "@/lib/portal/api";
import type {
  TransportOperationsSnapshot,
  TransportStopRow,
} from "@/lib/modules/transport-operations/types";

const EMPTY: TransportOperationsSnapshot = {
  routes: [], assignments: [], trips: [], notices: [], students: [], vehicles: [], staff: [],
};

function routeSummaries(snapshot: TransportOperationsSnapshot): BusRouteSummary[] {
  return snapshot.routes.map((route) => {
    const trip = snapshot.trips.find((item) => item.route_id === route.id && item.status === "in_progress");
    const lastIndex = trip ? route.stops.findIndex((stop) => stop.id === trip.last_stop_id) : -1;
    const stops: RouteStopItem[] = route.stops.map((stop, index) => ({
      id: stop.id,
      sequence: stop.stop_order,
      stopName: stop.name,
      scheduledTime: trip?.direction === "drop" ? stop.scheduled_drop_time : stop.scheduled_pickup_time,
      state: index < lastIndex ? "completed" : index === lastIndex ? "current" : "upcoming",
    }));
    return {
      id: route.id,
      routeCode: route.route_code,
      routeName: route.name,
      shift: "morning_pickup",
      vehicleLabel: route.vehicle_reg_no,
      vehicleRegNo: route.vehicle_reg_no,
      driverName: route.driver_name,
      attendantName: route.attendant_name,
      feedFreshness: "unavailable",
      activeTripVerified: Boolean(trip),
      delayMinutes: trip?.delay_minutes,
      currentStopName: route.stops.find((stop) => stop.id === trip?.last_stop_id)?.name,
      totalStopsCount: route.stops.length,
      stops,
      operationalNotes: trip?.freshness_note,
    };
  });
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="grid gap-1.5 text-xs font-semibold text-[#334155]">
      <span>{label}</span>
      {children}
    </label>
  );
}

const fieldClass = "min-h-10 rounded-xl border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#17243D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#087F8C]";

export function TransportOperationsClient({
  tenantId,
  schoolName,
  canManage,
}: {
  tenantId: string;
  schoolName: string;
  canManage: boolean;
}) {
  const [snapshot, setSnapshot] = useState<TransportOperationsSnapshot>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [routeId, setRouteId] = useState("");
  const [assignmentRouteId, setAssignmentRouteId] = useState("");
  const [stops, setStops] = useState<Array<Partial<TransportStopRow>>>([]);
  const [tripId, setTripId] = useState("");

  const load = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    try {
      const data = await portalFetchJson<TransportOperationsSnapshot>("/api/v1/transport/routes", { tenantId });
      setSnapshot(data);
      setRouteId((current) => data.routes.some((route) => route.id === current) ? current : data.routes[0]?.id ?? "");
      setTripId((current) => data.trips.some((trip) => trip.id === current && trip.status === "in_progress")
        ? current : data.trips.find((trip) => trip.status === "in_progress")?.id ?? "");
      setError(null);
    } catch (e) {
      setError(e instanceof PortalApiError ? e.message : "Transport data could not be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [tenantId]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const selectedRoute = snapshot.routes.find((route) => route.id === routeId) ?? null;
  const selectedTrip = snapshot.trips.find((trip) => trip.id === tripId) ?? null;

  useEffect(() => {
    const timer = setTimeout(() => {
      const route = snapshot.routes.find((item) => item.id === routeId);
      setStops(route?.stops.map((stop) => ({ ...stop })) ?? []);
    }, 0);
    return () => clearTimeout(timer);
  }, [routeId, snapshot.routes]);

  const update = useCallback(async (path: string, method: "POST" | "PUT" | "PATCH", body: unknown, success: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await portalFetchJson(path, { method, body, tenantId });
      setNotice(success);
      await load(true);
      return true;
    } catch (e) {
      setError(e instanceof PortalApiError ? e.message : "The transport update could not be saved.");
      return false;
    } finally {
      setBusy(false);
    }
  }, [load, tenantId]);

  const saveStops = async () => {
    if (!selectedRoute) return;
    const payload = stops.map((stop, index) => ({
      ...(stop.id ? { id: stop.id } : {}),
      stop_order: index + 1,
      name: stop.name ?? "",
      landmark: stop.landmark ?? null,
      scheduled_pickup_time: stop.scheduled_pickup_time ?? null,
      scheduled_drop_time: stop.scheduled_drop_time ?? null,
    }));
    await update(`/api/v1/transport/routes/${selectedRoute.id}/stops`, "PUT", payload, "Route stops saved.");
  };

  const submitVehicle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const seats = String(data.get("seats") ?? "").trim();
    const ok = await update("/api/v1/transport/vehicles", "POST", {
      reg_no: data.get("reg_no"),
      seats: seats ? Number(seats) : null,
      contractor_name: String(data.get("contractor_name") ?? "").trim() || null,
    }, "Vehicle added.");
    if (ok) form.reset();
  };

  const submitStaff = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const ok = await update("/api/v1/transport/staff", "POST", {
      role: data.get("role"),
      full_name: data.get("full_name"),
      gender: data.get("gender"),
      phone_last4: String(data.get("phone_last4") ?? "").trim() || null,
      vehicle_id: data.get("vehicle_id") || null,
    }, "Driver or attendant added.");
    if (ok) form.reset();
  };

  const submitRoute = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const ok = await update("/api/v1/transport/routes", "POST", {
      route_code: data.get("route_code"),
      name: data.get("name"),
      vehicle_id: data.get("vehicle_id") || null,
      driver_id: data.get("driver_id"),
      attendant_id: data.get("attendant_id") || null,
      morning_start_time: data.get("morning_start_time") || null,
      afternoon_start_time: data.get("afternoon_start_time") || null,
    }, "Route created.");
    if (ok) form.reset();
  };

  const createAssignment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const ok = await update("/api/v1/transport/assignments", "POST", {
      student_id: data.get("student_id"),
      route_id: assignmentRouteId,
      pickup_stop_id: data.get("pickup_stop_id"),
      drop_stop_id: data.get("drop_stop_id"),
    }, "Student assignment saved.");
    if (ok) form.reset();
  };

  const startTrip = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const route = snapshot.routes.find((row) => row.id === data.get("route_id"));
    if (!route?.vehicle_id) {
      setError("Assign a vehicle to this route before starting a trip.");
      return;
    }
    const ok = await update("/api/v1/transport/trips", "POST", {
      route_id: route.id,
      vehicle_id: route.vehicle_id,
      direction: data.get("direction"),
    }, "Trip started.");
    if (ok) form.reset();
  };

  const recordBoarding = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedTrip) return;
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const ok = await update(`/api/v1/transport/trips/${selectedTrip.id}/boarding`, "POST", {
      student_id: data.get("student_id"),
      stop_id: data.get("stop_id"),
      event_type: data.get("event_type"),
    }, "Boarding event recorded.");
    if (ok) form.reset();
  };

  const createNotice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const expiry = data.get("expires_at");
    if (typeof expiry !== "string" || !expiry) {
      setError("Choose when this notice expires.");
      return;
    }
    const ok = await update("/api/v1/transport/notices", "POST", {
      route_id: data.get("route_id") || null,
      title: data.get("title"),
      body: data.get("body"),
      severity: data.get("severity"),
      expires_at: new Date(expiry).toISOString(),
    }, "Notice published.");
    if (ok) form.reset();
  };

  const routeCards = useMemo(() => routeSummaries(snapshot), [snapshot]);

  if (loading) {
    return <div role="status" className="rounded-3xl border border-[#E4E8F1] bg-white p-8 text-sm text-[#64748B]">Loading transport operations…</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-widest text-[#087F8C]">School transport</p>
          <h1 className="mt-1 text-2xl font-bold text-[#17243D]">Routes, trips &amp; boarding</h1>
          <p className="mt-1 text-sm text-[#64748B]">{schoolName}</p>
        </div>
        <button type="button" onClick={() => void load(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-full border border-[#CBD5E1] bg-white px-4 py-2 text-sm font-semibold text-[#17243D] disabled:opacity-60">
          <RefreshCw className="h-4 w-4" aria-hidden="true" />{refreshing ? "Refreshing…" : "Refresh"}
        </button>
      </div>
      {error ? <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p> : null}
      {notice ? <p role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p> : null}
      <TransportWorkspace viewMode="operations" schoolName={schoolName} routes={routeCards} childAssignments={[]} />

      {canManage ? (
        <div className="grid gap-5 xl:grid-cols-2">
          <section className="space-y-4 rounded-3xl border border-[#E4E8F1] bg-white p-5">
            <h2 className="text-lg font-bold text-[#17243D]">Create route</h2>
            <details className="rounded-2xl border border-[#E4E8F1] bg-[#F5F8FB] p-4" open={snapshot.staff.filter((s) => s.role === "driver").length === 0}>
              <summary className="cursor-pointer text-sm font-bold text-[#17243D]">Add vehicle, driver or attendant</summary>
              <p className="mt-2 text-sm text-[#64748B]">A route needs a driver. Add your vehicles and drivers here first, then create the route.</p>
              <form onSubmit={submitVehicle} className="mt-3 grid gap-3 sm:grid-cols-3">
                <Field label="Registration number"><input className={fieldClass} name="reg_no" required minLength={6} maxLength={14} placeholder="UP32AB1234" /></Field>
                <Field label="Seats"><input className={fieldClass} type="number" name="seats" min={1} max={200} /></Field>
                <Field label="Contractor (if any)"><input className={fieldClass} name="contractor_name" maxLength={120} /></Field>
                <button disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#087F8C] px-4 text-sm font-semibold text-white disabled:opacity-60 sm:col-span-3"><Plus className="h-4 w-4" aria-hidden="true" />Add vehicle</button>
              </form>
              <form onSubmit={submitStaff} className="mt-4 grid gap-3 border-t border-[#E4E8F1] pt-4 sm:grid-cols-3">
                <Field label="Role"><select className={fieldClass} name="role" defaultValue="driver"><option value="driver">Driver</option><option value="attendant">Attendant</option></select></Field>
                <Field label="Full name"><input className={fieldClass} name="full_name" required minLength={2} maxLength={120} /></Field>
                <Field label="Gender"><select className={fieldClass} name="gender" required defaultValue=""><option value="" disabled>Select</option><option value="female">Female</option><option value="male">Male</option><option value="other">Other</option></select></Field>
                <Field label="Last 4 digits of phone"><input className={fieldClass} name="phone_last4" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} /></Field>
                <Field label="Vehicle"><select className={fieldClass} name="vehicle_id" defaultValue=""><option value="">Not assigned</option>{snapshot.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_no}</option>)}</select></Field>
                <button disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#087F8C] px-4 text-sm font-semibold text-white disabled:opacity-60 sm:self-end"><Plus className="h-4 w-4" aria-hidden="true" />Add person</button>
              </form>
            </details>
            <form onSubmit={submitRoute} className="grid gap-3 sm:grid-cols-2">
              <Field label="Route code"><input className={fieldClass} name="route_code" required maxLength={32} /></Field>
              <Field label="Route name"><input className={fieldClass} name="name" required maxLength={120} /></Field>
              <Field label="Vehicle"><select className={fieldClass} name="vehicle_id" defaultValue=""><option value="">No vehicle yet</option>{snapshot.vehicles.map((v) => <option key={v.id} value={v.id}>{v.reg_no}</option>)}</select></Field>
              <Field label="Driver"><select className={fieldClass} name="driver_id" required defaultValue=""><option value="" disabled>Select driver</option>{snapshot.staff.filter((s) => s.role === "driver").map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></Field>
              <Field label="Attendant"><select className={fieldClass} name="attendant_id" defaultValue=""><option value="">No attendant</option>{snapshot.staff.filter((s) => s.role === "attendant").map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></Field>
              <Field label="Morning start"><input className={fieldClass} type="time" name="morning_start_time" /></Field>
              <Field label="Afternoon start"><input className={fieldClass} type="time" name="afternoon_start_time" /></Field>
              <button disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#087F8C] px-4 text-sm font-semibold text-white disabled:opacity-60"><Plus className="h-4 w-4" aria-hidden="true" />Create route</button>
            </form>
            <div className="space-y-2 border-t border-[#E4E8F1] pt-4">
              <h3 className="text-sm font-bold text-[#17243D]">Published routes</h3>
              {snapshot.routes.length === 0 ? <p className="text-sm text-[#64748B]">No routes created yet.</p> : snapshot.routes.map((route) => (
                <div key={route.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F8FB] px-3 py-2">
                  <span className="text-sm font-semibold text-[#17243D]">{route.route_code} · {route.name} <span className="font-normal text-[#64748B]">({route.status})</span></span>
                  <button type="button" disabled={busy} onClick={() => void update(`/api/v1/transport/routes/${route.id}`, "PATCH", { status: route.status === "active" ? "inactive" : "active" }, "Route status updated.")} className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#17243D]">{route.status === "active" ? "Deactivate" : "Activate"}</button>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-4 rounded-3xl border border-[#E4E8F1] bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><h2 className="text-lg font-bold text-[#17243D]">Ordered stops</h2><p className="text-xs text-[#64748B]">Saving replaces the route schedule atomically.</p></div>
              <select aria-label="Route for stops" className={fieldClass} value={routeId} onChange={(e) => setRouteId(e.target.value)}><option value="">Select route</option>{snapshot.routes.map((r) => <option key={r.id} value={r.id}>{r.route_code}</option>)}</select>
            </div>
            {stops.map((stop, index) => (
              <div key={stop.id ?? `new-${index}`} className="grid gap-2 rounded-xl bg-[#F5F8FB] p-3 sm:grid-cols-[1fr_auto_auto]">
                <input aria-label={`Stop ${index + 1} name`} className={fieldClass} value={stop.name ?? ""} placeholder={`Stop ${index + 1}`} onChange={(e) => setStops((old) => old.map((item, i) => i === index ? { ...item, name: e.target.value } : item))} />
                <div className="flex gap-2">
                  <input aria-label={`Stop ${index + 1} pickup time`} type="time" className={fieldClass} value={(stop.scheduled_pickup_time ?? "").slice(0, 5)} onChange={(e) => setStops((old) => old.map((item, i) => i === index ? { ...item, scheduled_pickup_time: e.target.value || null } : item))} />
                  <input aria-label={`Stop ${index + 1} drop time`} type="time" className={fieldClass} value={(stop.scheduled_drop_time ?? "").slice(0, 5)} onChange={(e) => setStops((old) => old.map((item, i) => i === index ? { ...item, scheduled_drop_time: e.target.value || null } : item))} />
                </div>
                <div className="flex gap-1">
                  <button type="button" aria-label="Move stop up" disabled={index === 0} onClick={() => setStops((old) => old.map((item, i) => i === index - 1 ? old[index]! : i === index ? old[index - 1]! : item))} className="rounded-lg border border-[#CBD5E1] bg-white p-2 disabled:opacity-40"><ChevronUp className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" aria-label="Move stop down" disabled={index === stops.length - 1} onClick={() => setStops((old) => old.map((item, i) => i === index ? old[index + 1]! : i === index + 1 ? old[index]! : item))} className="rounded-lg border border-[#CBD5E1] bg-white p-2 disabled:opacity-40"><ChevronDown className="h-4 w-4" aria-hidden="true" /></button>
                  <button type="button" aria-label="Remove stop" onClick={() => setStops((old) => old.filter((_, i) => i !== index))} className="rounded-lg border border-red-200 bg-white p-2 text-red-700"><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!selectedRoute || busy} onClick={() => setStops((old) => [...old, { stop_order: old.length + 1, name: "", landmark: null, scheduled_pickup_time: null, scheduled_drop_time: null }])} className="inline-flex items-center gap-2 rounded-xl border border-[#CBD5E1] px-4 py-2 text-sm font-semibold text-[#17243D]"><Plus className="h-4 w-4" aria-hidden="true" />Add stop</button>
              <button type="button" disabled={!selectedRoute || busy} onClick={() => void saveStops()} className="inline-flex items-center gap-2 rounded-xl bg-[#087F8C] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save className="h-4 w-4" aria-hidden="true" />Save stops</button>
            </div>
          </section>

          <section className="space-y-4 rounded-3xl border border-[#E4E8F1] bg-white p-5">
            <h2 className="text-lg font-bold text-[#17243D]">Student assignments</h2>
            <form onSubmit={createAssignment} className="grid gap-3 sm:grid-cols-2">
              <Field label="Student"><select className={fieldClass} name="student_id" required defaultValue=""><option value="" disabled>Select student</option>{snapshot.students.map((s) => <option key={s.id} value={s.id}>{s.full_name}{s.class_label ? ` · ${s.class_label}` : ""}</option>)}</select></Field>
              <Field label="Route"><select className={fieldClass} name="route_id" required value={assignmentRouteId} onChange={(e) => setAssignmentRouteId(e.target.value)}><option value="" disabled>Select route</option>{snapshot.routes.filter((r) => r.status === "active").map((r) => <option key={r.id} value={r.id}>{r.route_code} · {r.name}</option>)}</select></Field>
              <Field label="Pickup stop"><select className={fieldClass} name="pickup_stop_id" required defaultValue=""><option value="" disabled>Select stop</option>{snapshot.routes.find((route) => route.id === assignmentRouteId)?.stops.map((s) => <option key={s.id} value={s.id}>{s.stop_order}. {s.name}</option>)}</select></Field>
              <Field label="Drop stop"><select className={fieldClass} name="drop_stop_id" required defaultValue=""><option value="" disabled>Select stop</option>{snapshot.routes.find((route) => route.id === assignmentRouteId)?.stops.map((s) => <option key={s.id} value={s.id}>{s.stop_order}. {s.name}</option>)}</select></Field>
              <button disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#087F8C] px-4 text-sm font-semibold text-white disabled:opacity-60"><UserRoundCheck className="h-4 w-4" aria-hidden="true" />Assign student</button>
            </form>
            <ul className="space-y-2 border-t border-[#E4E8F1] pt-4">
              {snapshot.assignments.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F5F8FB] px-3 py-2 text-sm">
                  <span className="text-[#17243D]">{a.student_name} · {a.route_code} <span className="text-[#64748B]">({a.status})</span></span>
                  {a.status === "active" ? <button type="button" disabled={busy} onClick={() => void update("/api/v1/transport/assignments", "POST", { assignment_id: a.id, status: "ended" }, "Student unassigned.")} className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1 text-xs font-semibold">Unassign</button> : null}
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-4 rounded-3xl border border-[#E4E8F1] bg-white p-5">
            <h2 className="text-lg font-bold text-[#17243D]">Trips &amp; boarding</h2>
            <form onSubmit={startTrip} className="grid gap-3 sm:grid-cols-3">
              <Field label="Route"><select className={fieldClass} name="route_id" required defaultValue=""><option value="" disabled>Select route</option>{snapshot.routes.filter((r) => r.status === "active").map((r) => <option key={r.id} value={r.id}>{r.route_code}</option>)}</select></Field>
              <Field label="Direction"><select className={fieldClass} name="direction"><option value="pickup">Pickup</option><option value="drop">Drop</option></select></Field>
              <button disabled={busy} className="mt-auto inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#087F8C] px-4 text-sm font-semibold text-white disabled:opacity-60"><Send className="h-4 w-4" aria-hidden="true" />Start trip</button>
            </form>
            <div className="space-y-2">
              {snapshot.trips.slice(0, 8).map((trip) => {
                const route = snapshot.routes.find((item) => item.id === trip.route_id);
                return (
                  <div key={trip.id} className="rounded-xl bg-[#F5F8FB] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-[#17243D]">{route?.route_code ?? "Route"} · {trip.direction} · {trip.status}</p>
                      {trip.status === "in_progress" ? <div className="flex gap-2">
                        <button type="button" aria-pressed={tripId === trip.id} onClick={() => setTripId(trip.id)} className={`rounded-lg px-3 py-1 text-xs font-semibold ${tripId === trip.id ? "bg-[#103B46] text-white" : "border border-[#CBD5E1] bg-white text-[#17243D]"}`}>Select</button>
                        <select aria-label="Current stop" className={fieldClass} id={`trip-stop-${trip.id}`} defaultValue=""><option value="" disabled>Mark stop reached</option>{route?.stops.map((stop) => <option key={stop.id} value={stop.id}>{stop.stop_order}. {stop.name}</option>)}</select>
                        <button type="button" disabled={busy} onClick={() => {
                          const input = document.getElementById(`trip-stop-${trip.id}`);
                          const stopId = input instanceof HTMLSelectElement ? input.value : "";
                          if (stopId) void update(`/api/v1/transport/trips/${trip.id}`, "PATCH", { action: "progress", stop_id: stopId }, "Trip progress updated.");
                        }} className="rounded-lg border border-[#CBD5E1] bg-white px-3 py-1 text-xs font-semibold">Update</button>
                        <button type="button" disabled={busy} onClick={() => void update(`/api/v1/transport/trips/${trip.id}`, "PATCH", { action: "complete" }, "Trip completed.")} className="inline-flex items-center gap-1 rounded-lg bg-[#147D58] px-3 py-1 text-xs font-semibold text-white"><CircleStop className="h-3.5 w-3.5" aria-hidden="true" />Complete</button>
                      </div> : null}
                    </div>
                    {trip.last_ping_at ? <p className="mt-1 text-xs text-[#64748B]">Progress updated {new Date(trip.last_ping_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p> : null}
                  </div>
                );
              })}
            </div>
            {selectedTrip?.status === "in_progress" ? (
              <form onSubmit={recordBoarding} className="grid gap-3 border-t border-[#E4E8F1] pt-4 sm:grid-cols-3">
                <Field label="Assigned student"><select className={fieldClass} name="student_id" required defaultValue=""><option value="" disabled>Select student</option>{snapshot.assignments.filter((a) => a.route_id === selectedTrip.route_id && a.status === "active").map((a) => <option key={a.student_id} value={a.student_id}>{a.student_name}</option>)}</select></Field>
                <Field label="Stop"><select className={fieldClass} name="stop_id" required defaultValue=""><option value="" disabled>Select stop</option>{snapshot.routes.find((r) => r.id === selectedTrip.route_id)?.stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
                <Field label="Event"><select className={fieldClass} name="event_type"><option value="boarded">Boarded</option><option value="alighted">Alighted</option><option value="absent">Absent</option></select></Field>
                <button disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#103B46] px-4 text-sm font-semibold text-white disabled:opacity-60"><Check className="h-4 w-4" aria-hidden="true" />Record event</button>
              </form>
            ) : null}
          </section>

          <section className="space-y-4 rounded-3xl border border-[#E4E8F1] bg-white p-5 xl:col-span-2">
            <h2 className="text-lg font-bold text-[#17243D]">Route notices</h2>
            <form onSubmit={createNotice} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <Field label="Route (optional)"><select className={fieldClass} name="route_id" defaultValue=""><option value="">All assigned routes</option>{snapshot.routes.map((r) => <option key={r.id} value={r.id}>{r.route_code}</option>)}</select></Field>
              <Field label="Severity"><select className={fieldClass} name="severity"><option value="info">Information</option><option value="delay">Delay</option><option value="urgent">Urgent</option></select></Field>
              <Field label="Expires at"><input className={fieldClass} type="datetime-local" name="expires_at" required /></Field>
              <Field label="Title"><input className={fieldClass} name="title" required maxLength={160} /></Field>
              <Field label="Message"><input className={fieldClass} name="body" required maxLength={2000} /></Field>
              <button disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-[#087F8C] px-4 text-sm font-semibold text-white disabled:opacity-60"><Send className="h-4 w-4" aria-hidden="true" />Publish notice</button>
            </form>
            <ul className="grid gap-2 sm:grid-cols-2">
              {snapshot.notices.map((item) => <li key={item.id} className="rounded-xl bg-[#F5F8FB] p-3"><p className="text-sm font-semibold text-[#17243D]">{item.title} · {item.severity}</p><p className="mt-1 text-xs text-[#64748B]">{item.body} · Expires {new Date(item.expires_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}</p></li>)}
            </ul>
          </section>
        </div>
      ) : <p className="rounded-xl border border-[#E4E8F1] bg-white p-4 text-sm text-[#64748B]">This account has read-only transport access.</p>}
    </div>
  );
}
