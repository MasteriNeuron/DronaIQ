"use client";

import { useEffect, useState } from "react";
import type {
  TransportOperationsSnapshot,
  TransportRouteRow,
} from "@/lib/modules/transport-operations/types";
import {
  formatInrFromPaise,
  transportApi,
  type TransportZoneRow,
} from "../_lib/api";
import { filterRoutes, formatShortTime, summarizeRoutes } from "../_lib/directory";
import {
  TrnBadge,
  TrnBanner,
  TrnCard,
  TrnEmpty,
  TrnModal,
} from "../_components/TransportUI";

interface EditableStop {
  id?: string;
  name: string;
  landmark: string;
  scheduled_pickup_time: string;
  scheduled_drop_time: string;
}

export function RoutesConsole() {
  const [tab, setTab] = useState<"routes" | "zones">("routes");
  const [snapshot, setSnapshot] = useState<TransportOperationsSnapshot | null>(null);
  const [zones, setZones] = useState<TransportZoneRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [campusFilter, setCampusFilter] = useState("");

  // Route create/edit modal
  const [routeModalOpen, setRouteModalOpen] = useState(false);
  const [editingRoute, setEditingRoute] = useState<TransportRouteRow | null>(null);
  const [routeCode, setRouteCode] = useState("");
  const [routeName, setRouteName] = useState("");
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [attendantId, setAttendantId] = useState("");
  const [routeStatus, setRouteStatus] = useState<"active" | "inactive">("active");
  const [morningTime, setMorningTime] = useState("07:00");
  const [afternoonTime, setAfternoonTime] = useState("14:30");
  const [savingRoute, setSavingRoute] = useState(false);

  // Stops editor modal
  const [stopsRoute, setStopsRoute] = useState<TransportRouteRow | null>(null);
  const [editableStops, setEditableStops] = useState<EditableStop[]>([]);
  const [savingStops, setSavingStops] = useState(false);

  // Zone form
  const [zoneCode, setZoneCode] = useState("");
  const [zoneName, setZoneName] = useState("");
  const [minKm, setMinKm] = useState("0");
  const [maxKm, setMaxKm] = useState("5");
  const [monthlyFeeRs, setMonthlyFeeRs] = useState("1500");
  const [zoneCampus, setZoneCampus] = useState("");
  const [savingZone, setSavingZone] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([transportApi.getSnapshot(), transportApi.listZones()])
      .then(([snap, zoneRes]) => {
        if (!active) return;
        setSnapshot(snap);
        setZones(zoneRes.items ?? []);
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load routes and zones.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const drivers = snapshot ? snapshot.staff.filter((s) => s.role === "driver") : [];
  const attendants = snapshot ? snapshot.staff.filter((s) => s.role === "attendant") : [];
  const filteredRoutes = snapshot ? filterRoutes(snapshot.routes, search, statusFilter) : [];
  const summaryMap = new Map(
    (snapshot ? summarizeRoutes(snapshot) : []).map((s) => [s.route.id, s]),
  );

  const filteredZones = zones.filter((z) => {
    if (!campusFilter.trim()) return true;
    return (z.campus_code ?? "").toLowerCase().includes(campusFilter.trim().toLowerCase());
  });

  function openCreateRoute() {
    setEditingRoute(null);
    setRouteCode("");
    setRouteName("");
    setVehicleId("");
    setDriverId(drivers[0]?.id ?? "");
    setAttendantId("");
    setRouteStatus("active");
    setMorningTime("07:00");
    setAfternoonTime("14:30");
    setRouteModalOpen(true);
  }

  function openEditRoute(route: TransportRouteRow) {
    setEditingRoute(route);
    setRouteCode(route.route_code);
    setRouteName(route.name);
    setVehicleId(route.vehicle_id ?? "");
    setDriverId(route.driver_id);
    setAttendantId(route.attendant_id ?? "");
    setRouteStatus(route.status);
    setMorningTime(route.morning_start_time ? route.morning_start_time.slice(0, 5) : "");
    setAfternoonTime(route.afternoon_start_time ? route.afternoon_start_time.slice(0, 5) : "");
    setRouteModalOpen(true);
  }

  async function handleSaveRoute(e: React.FormEvent) {
    e.preventDefault();
    if (!routeCode.trim() || !routeName.trim() || !driverId) {
      setError("Route code, route name, and driver are required.");
      return;
    }
    setSavingRoute(true);
    setError(null);
    try {
      const payload = {
        route_code: routeCode.trim(),
        name: routeName.trim(),
        vehicle_id: vehicleId || null,
        driver_id: driverId,
        attendant_id: attendantId || null,
        status: routeStatus,
        morning_start_time: morningTime.trim() || null,
        afternoon_start_time: afternoonTime.trim() || null,
      };
      if (editingRoute) {
        await transportApi.updateRoute(editingRoute.id, payload);
        setNotice(`Route ${payload.route_code} updated.`);
      } else {
        await transportApi.createRoute(payload);
        setNotice(`Route ${payload.route_code} created.`);
      }
      setRouteModalOpen(false);
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save route.");
    } finally {
      setSavingRoute(false);
    }
  }

  function openStopsEditor(route: TransportRouteRow) {
    setStopsRoute(route);
    const sorted = [...route.stops].sort((a, b) => a.stop_order - b.stop_order);
    setEditableStops(
      sorted.map((s) => ({
        id: s.id,
        name: s.name,
        landmark: s.landmark ?? "",
        scheduled_pickup_time: s.scheduled_pickup_time ? s.scheduled_pickup_time.slice(0, 5) : "",
        scheduled_drop_time: s.scheduled_drop_time ? s.scheduled_drop_time.slice(0, 5) : "",
      })),
    );
  }

  function moveStop(index: number, delta: -1 | 1) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= editableStops.length) return;
    const copy = [...editableStops];
    const [moved] = copy.splice(index, 1);
    if (!moved) return;
    copy.splice(nextIdx, 0, moved);
    setEditableStops(copy);
  }

  async function handleSaveStops(e: React.FormEvent) {
    e.preventDefault();
    if (!stopsRoute) return;
    const validStops = editableStops.filter((s) => s.name.trim().length > 0);
    setSavingStops(true);
    setError(null);
    try {
      await transportApi.replaceStops(
        stopsRoute.id,
        validStops.map((s, idx) => ({
          ...(s.id ? { id: s.id } : {}),
          stop_order: idx + 1,
          name: s.name.trim(),
          landmark: s.landmark.trim() || null,
          scheduled_pickup_time: s.scheduled_pickup_time.trim() || null,
          scheduled_drop_time: s.scheduled_drop_time.trim() || null,
        })),
      );
      setNotice(`Saved ${validStops.length} stop(s) for route ${stopsRoute.route_code}.`);
      setStopsRoute(null);
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save route stops.");
    } finally {
      setSavingStops(false);
    }
  }

  async function handleCreateZone(e: React.FormEvent) {
    e.preventDefault();
    const minVal = Number(minKm);
    const maxVal = Number(maxKm);
    const feePaise = Math.round(Number(monthlyFeeRs || "0") * 100);
    if (!zoneCode.trim() || !zoneName.trim() || !(maxVal > minVal)) {
      setError("Provide a zone code, name, and ensure max distance is greater than min distance.");
      return;
    }
    setSavingZone(true);
    setError(null);
    try {
      await transportApi.createZone({
        code: zoneCode.trim(),
        name: zoneName.trim(),
        min_distance_km: minVal,
        max_distance_km: maxVal,
        monthly_fee_paise: feePaise,
        campus_code: zoneCampus.trim(),
      });
      setNotice(`Distance zone ${zoneCode.trim()} created.`);
      setZoneCode("");
      setZoneName("");
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create zone.");
    } finally {
      setSavingZone(false);
    }
  }

  return (
    <div>
      <div className="trn-header">
        <div>
          <h1 className="trn-title">Routes, Stops &amp; Distance Zones</h1>
          <p className="trn-subtitle">
            Configure school bus routes, pickup/drop stop sequencing, vehicle &amp; crew assignments, and fee zones.
          </p>
        </div>
        <div className="trn-actions">
          <button type="button" className="trn-btn trn-btn-primary" onClick={openCreateRoute}>
            + Create Route
          </button>
        </div>
      </div>

      {error ? (
        <TrnBanner tone="danger" onDismiss={() => setError(null)}>
          {error}
        </TrnBanner>
      ) : null}
      {notice ? (
        <TrnBanner tone="success" onDismiss={() => setNotice(null)}>
          {notice}
        </TrnBanner>
      ) : null}

      <div className="trn-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "routes"}
          className="trn-tab"
          onClick={() => setTab("routes")}
        >
          Routes &amp; Stop Sequences ({snapshot?.routes.length ?? 0})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "zones"}
          className="trn-tab"
          onClick={() => setTab("zones")}
        >
          Distance &amp; Fee Zones ({zones.length})
        </button>
      </div>

      {tab === "routes" ? (
        <TrnCard
          title="Configured Routes"
          subtitle="Search by route code, vehicle registration, driver, or stop name"
        >
          <div className="trn-toolbar">
            <input
              type="search"
              className="trn-input"
              style={{ maxWidth: "20rem" }}
              placeholder="Search routes, vehicles, drivers, stops…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="trn-select"
              style={{ maxWidth: "11rem" }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "all" | "active" | "inactive")}
              aria-label="Filter by route status"
            >
              <option value="all">All statuses</option>
              <option value="active">Active only</option>
              <option value="inactive">Inactive only</option>
            </select>
          </div>

          {loading ? (
            <TrnEmpty title="Loading routes…" />
          ) : filteredRoutes.length === 0 ? (
            <TrnEmpty title="No matching routes" detail="Adjust your filters or create a new route." />
          ) : (
            <div className="trn-table-wrap">
              <table className="trn-table">
                <thead>
                  <tr>
                    <th>Route</th>
                    <th>Vehicle &amp; Crew</th>
                    <th>Schedule</th>
                    <th>Stops</th>
                    <th>Assigned</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRoutes.map((route) => {
                    const summary = summaryMap.get(route.id);
                    return (
                      <tr key={route.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>
                            {route.route_code} — {route.name}
                          </div>
                          <div className="trn-help trn-mono">{route.id.slice(0, 8)}</div>
                        </td>
                        <td>
                          <div>{route.vehicle_reg_no ?? "No vehicle"}</div>
                          <div className="trn-help">
                            Driver: {route.driver_name ?? "—"}
                            {route.attendant_name ? ` · Attendant: ${route.attendant_name}` : ""}
                          </div>
                        </td>
                        <td>
                          <div>AM: {formatShortTime(route.morning_start_time)}</div>
                          <div className="trn-help">PM: {formatShortTime(route.afternoon_start_time)}</div>
                        </td>
                        <td>
                          <div>{route.stops.length} stop(s)</div>
                          {route.stops.length > 0 ? (
                            <div className="trn-help">
                              {route.stops
                                .slice(0, 2)
                                .map((s) => s.name)
                                .join(" → ")}
                              {route.stops.length > 2 ? " → …" : ""}
                            </div>
                          ) : null}
                        </td>
                        <td>{summary?.activeStudents ?? 0} active</td>
                        <td>
                          <TrnBadge tone={route.status === "active" ? "success" : "neutral"}>
                            {route.status}
                          </TrnBadge>
                        </td>
                        <td>
                          <div className="trn-actions">
                            <button
                              type="button"
                              className="trn-btn trn-btn-secondary trn-btn-sm"
                              onClick={() => openEditRoute(route)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="trn-btn trn-btn-secondary trn-btn-sm"
                              onClick={() => openStopsEditor(route)}
                            >
                              Stops ({route.stops.length})
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TrnCard>
      ) : (
        <div className="trn-grid-2">
          <TrnCard
            title="Distance & Fee Zones"
            subtitle="Used for distance-based transport billing and campus scoping"
          >
            <div className="trn-toolbar">
              <input
                type="search"
                className="trn-input"
                placeholder="Filter by campus code…"
                value={campusFilter}
                onChange={(e) => setCampusFilter(e.target.value)}
              />
            </div>
            {filteredZones.length === 0 ? (
              <TrnEmpty title="No zones configured" detail="Create a distance zone on the right." />
            ) : (
              <div className="trn-table-wrap">
                <table className="trn-table">
                  <thead>
                    <tr>
                      <th>Code / Name</th>
                      <th>Distance</th>
                      <th>Monthly Fee</th>
                      <th>Campus</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredZones.map((z) => (
                      <tr key={z.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{z.code}</div>
                          <div className="trn-help">{z.name}</div>
                        </td>
                        <td>
                          {z.min_distance_km} – {z.max_distance_km} km
                        </td>
                        <td>{formatInrFromPaise(z.monthly_fee_paise)}</td>
                        <td>{z.campus_code || "All"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TrnCard>

          <TrnCard title="Create Distance Zone" subtitle="Define km slab and reference monthly fee">
            <form onSubmit={handleCreateZone} className="trn-form-grid">
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Zone Code *</span>
                  <input
                    className="trn-input"
                    value={zoneCode}
                    onChange={(e) => setZoneCode(e.target.value)}
                    placeholder="Z1-NORTH"
                    required
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Campus Code</span>
                  <input
                    className="trn-input"
                    value={zoneCampus}
                    onChange={(e) => setZoneCampus(e.target.value)}
                    placeholder="MAIN (optional)"
                  />
                </label>
              </div>
              <label className="trn-field">
                <span className="trn-label">Zone Name *</span>
                <input
                  className="trn-input"
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  placeholder="Inner Ring (0–5 km)"
                  required
                />
              </label>
              <div className="trn-form-grid trn-form-grid-3">
                <label className="trn-field">
                  <span className="trn-label">Min km *</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    className="trn-input"
                    value={minKm}
                    onChange={(e) => setMinKm(e.target.value)}
                    required
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Max km *</span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    className="trn-input"
                    value={maxKm}
                    onChange={(e) => setMaxKm(e.target.value)}
                    required
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Monthly Fee (INR)</span>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    className="trn-input"
                    value={monthlyFeeRs}
                    onChange={(e) => setMonthlyFeeRs(e.target.value)}
                  />
                </label>
              </div>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingZone}>
                  {savingZone ? "Creating…" : "Create Zone"}
                </button>
              </div>
            </form>
          </TrnCard>
        </div>
      )}

      <TrnModal
        open={routeModalOpen}
        title={editingRoute ? `Edit Route ${editingRoute.route_code}` : "Create New Route"}
        subtitle="Assign a driver, optional attendant, vehicle, and morning/afternoon departure times."
        onClose={() => setRouteModalOpen(false)}
      >
        <form onSubmit={handleSaveRoute} className="trn-form-grid">
          <div className="trn-form-grid trn-form-grid-2">
            <label className="trn-field">
              <span className="trn-label">Route Code *</span>
              <input
                className="trn-input"
                value={routeCode}
                onChange={(e) => setRouteCode(e.target.value)}
                placeholder="R-01"
                required
              />
            </label>
            <label className="trn-field">
              <span className="trn-label">Status</span>
              <select
                className="trn-select"
                value={routeStatus}
                onChange={(e) => setRouteStatus(e.target.value as "active" | "inactive")}
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          </div>
          <label className="trn-field">
            <span className="trn-label">Route Name *</span>
            <input
              className="trn-input"
              value={routeName}
              onChange={(e) => setRouteName(e.target.value)}
              placeholder="Gomti Nagar Express"
              required
            />
          </label>
          <div className="trn-form-grid trn-form-grid-3">
            <label className="trn-field">
              <span className="trn-label">Vehicle</span>
              <select className="trn-select" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                <option value="">Unassigned</option>
                {(snapshot?.vehicles ?? []).map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.reg_no}
                  </option>
                ))}
              </select>
            </label>
            <label className="trn-field">
              <span className="trn-label">Driver *</span>
              <select
                className="trn-select"
                value={driverId}
                onChange={(e) => setDriverId(e.target.value)}
                required
              >
                <option value="">Select driver</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name}
                  </option>
                ))}
              </select>
            </label>
            <label className="trn-field">
              <span className="trn-label">Attendant</span>
              <select
                className="trn-select"
                value={attendantId}
                onChange={(e) => setAttendantId(e.target.value)}
              >
                <option value="">None</option>
                {attendants.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.full_name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="trn-form-grid trn-form-grid-2">
            <label className="trn-field">
              <span className="trn-label">Morning Start (HH:MM)</span>
              <input
                type="time"
                className="trn-input"
                value={morningTime}
                onChange={(e) => setMorningTime(e.target.value)}
              />
            </label>
            <label className="trn-field">
              <span className="trn-label">Afternoon Start (HH:MM)</span>
              <input
                type="time"
                className="trn-input"
                value={afternoonTime}
                onChange={(e) => setAfternoonTime(e.target.value)}
              />
            </label>
          </div>
          <div className="trn-actions" style={{ justifyContent: "flex-end", marginTop: "0.5rem" }}>
            <button type="button" className="trn-btn trn-btn-secondary" onClick={() => setRouteModalOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="trn-btn trn-btn-primary" disabled={savingRoute}>
              {savingRoute ? "Saving…" : editingRoute ? "Save Changes" : "Create Route"}
            </button>
          </div>
        </form>
      </TrnModal>

      <TrnModal
        open={Boolean(stopsRoute)}
        title={stopsRoute ? `Stop Sequence — ${stopsRoute.route_code}` : "Stops"}
        subtitle="Order pickup and drop stops. Saving replaces the route's stop sequence."
        onClose={() => setStopsRoute(null)}
      >
        <form onSubmit={handleSaveStops} className="trn-form-grid">
          {editableStops.length === 0 ? (
            <TrnEmpty title="No stops yet" detail="Add the first stop below." />
          ) : (
            editableStops.map((stop, idx) => (
              <div
                key={stop.id ?? `new-${idx}`}
                style={{
                  border: "1px solid var(--trn-border)",
                  borderRadius: "0.6rem",
                  padding: "0.75rem",
                  display: "grid",
                  gap: "0.5rem",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  <strong style={{ fontSize: "0.85rem" }}>Stop #{idx + 1}</strong>
                  <div className="trn-actions">
                    <button
                      type="button"
                      className="trn-btn trn-btn-secondary trn-btn-sm"
                      disabled={idx === 0}
                      onClick={() => moveStop(idx, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="trn-btn trn-btn-secondary trn-btn-sm"
                      disabled={idx === editableStops.length - 1}
                      onClick={() => moveStop(idx, 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      className="trn-btn trn-btn-danger trn-btn-sm"
                      onClick={() => setEditableStops((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      Remove
                    </button>
                  </div>
                </div>
                <div className="trn-form-grid trn-form-grid-2">
                  <input
                    className="trn-input"
                    placeholder="Stop name *"
                    value={stop.name}
                    onChange={(e) =>
                      setEditableStops((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, name: e.target.value } : s)),
                      )
                    }
                    required
                  />
                  <input
                    className="trn-input"
                    placeholder="Landmark (optional)"
                    value={stop.landmark}
                    onChange={(e) =>
                      setEditableStops((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, landmark: e.target.value } : s)),
                      )
                    }
                  />
                </div>
                <div className="trn-form-grid trn-form-grid-2">
                  <label className="trn-field">
                    <span className="trn-help">Pickup Time</span>
                    <input
                      type="time"
                      className="trn-input"
                      value={stop.scheduled_pickup_time}
                      onChange={(e) =>
                        setEditableStops((prev) =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, scheduled_pickup_time: e.target.value } : s,
                          ),
                        )
                      }
                    />
                  </label>
                  <label className="trn-field">
                    <span className="trn-help">Drop Time</span>
                    <input
                      type="time"
                      className="trn-input"
                      value={stop.scheduled_drop_time}
                      onChange={(e) =>
                        setEditableStops((prev) =>
                          prev.map((s, i) =>
                            i === idx ? { ...s, scheduled_drop_time: e.target.value } : s,
                          ),
                        )
                      }
                    />
                  </label>
                </div>
              </div>
            ))
          )}

          <div className="trn-actions" style={{ justifyContent: "space-between", marginTop: "0.5rem" }}>
            <button
              type="button"
              className="trn-btn trn-btn-secondary"
              onClick={() =>
                setEditableStops((prev) => [
                  ...prev,
                  { name: "", landmark: "", scheduled_pickup_time: "", scheduled_drop_time: "" },
                ])
              }
            >
              + Add Stop
            </button>
            <div className="trn-actions">
              <button type="button" className="trn-btn trn-btn-secondary" onClick={() => setStopsRoute(null)}>
                Cancel
              </button>
              <button type="submit" className="trn-btn trn-btn-primary" disabled={savingStops}>
                {savingStops ? "Saving…" : "Save Stop Sequence"}
              </button>
            </div>
          </div>
        </form>
      </TrnModal>
    </div>
  );
}
