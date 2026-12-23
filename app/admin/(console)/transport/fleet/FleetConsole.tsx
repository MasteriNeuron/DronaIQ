"use client";

import { useEffect, useState } from "react";
import type { TransportOperationsSnapshot } from "@/lib/modules/transport-operations/types";
import {
  formatInrFromPaise,
  generateIdempotencyKey,
  isValidPrivateVaultKey,
  transportApi,
  type FuelLogResult,
  type IssuedGpsCredential,
  type TransportZoneRow,
} from "../_lib/api";
import { TrnBadge, TrnBanner, TrnCard, TrnEmpty } from "../_components/TransportUI";

export function FleetConsole() {
  const [tab, setTab] = useState<"vehicles" | "crew" | "maintenance" | "gps">("vehicles");
  const [snapshot, setSnapshot] = useState<TransportOperationsSnapshot | null>(null);
  const [zones, setZones] = useState<TransportZoneRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Vehicle spec state (odometer is intentionally omitted; only fuel logs advance odometer)
  const [specVehicleId, setSpecVehicleId] = useState("");
  const [ownershipType, setOwnershipType] = useState<"owned" | "leased" | "contracted">("owned");
  const [fuelType, setFuelType] = useState<"diesel" | "petrol" | "cng" | "electric" | "hybrid">("diesel");
  const [makeModel, setMakeModel] = useState("");
  const [modelYear, setModelYear] = useState("");
  const [chassisLast4, setChassisLast4] = useState("");
  const [engineLast4, setEngineLast4] = useState("");
  const [wheelchairAccessible, setWheelchairAccessible] = useState(false);
  const [cctvInstalled, setCctvInstalled] = useState(true);
  const [gpsDeviceRef, setGpsDeviceRef] = useState("");
  const [specZoneId, setSpecZoneId] = useState("");
  const [specCampus, setSpecCampus] = useState("");
  const [savingSpec, setSavingSpec] = useState(false);

  // Maintenance state
  const [maintVehicleId, setMaintVehicleId] = useState("");
  const [maintType, setMaintType] = useState<
    "preventive" | "repair" | "breakdown" | "inspection" | "tyre" | "battery" | "other"
  >("preventive");
  const [maintDesc, setMaintDesc] = useState("");
  const [maintVendor, setMaintVendor] = useState("");
  const [maintCostRs, setMaintCostRs] = useState("0");
  const [maintOdometer, setMaintOdometer] = useState("");
  const [maintNextDue, setMaintNextDue] = useState("");
  const [maintReceiptKey, setMaintReceiptKey] = useState("");
  const [maintStatus, setMaintStatus] = useState<"open" | "in_progress" | "completed" | "cancelled">("open");
  const [savingMaint, setSavingMaint] = useState(false);

  // Fuel state
  const [fuelVehicleId, setFuelVehicleId] = useState("");
  const [fuelLogType, setFuelLogType] = useState<"diesel" | "petrol" | "cng" | "electric">("diesel");
  const [fuelQty, setFuelQty] = useState("");
  const [fuelCostRs, setFuelCostRs] = useState("");
  const [fuelOdometer, setFuelOdometer] = useState("");
  const [fuelVendor, setFuelVendor] = useState("");
  const [fuelReceiptKey, setFuelReceiptKey] = useState("");
  const [savingFuel, setSavingFuel] = useState(false);
  const [lastFuelResult, setLastFuelResult] = useState<FuelLogResult | null>(null);

  // GPS credential state
  const [issuedCredential, setIssuedCredential] = useState<IssuedGpsCredential | null>(null);
  const [busyVehicleId, setBusyVehicleId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([transportApi.getSnapshot(), transportApi.listZones()])
      .then(([snap, zoneRes]) => {
        if (!active) return;
        setSnapshot(snap);
        setZones(zoneRes.items ?? []);
        if (snap.vehicles[0]?.id) {
          setSpecVehicleId((cur) => cur || snap.vehicles[0]!.id);
          setMaintVehicleId((cur) => cur || snap.vehicles[0]!.id);
          setFuelVehicleId((cur) => cur || snap.vehicles[0]!.id);
        }
        setError(null);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load fleet directory.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  async function handleSaveSpec(e: React.FormEvent) {
    e.preventDefault();
    if (!specVehicleId) {
      setError("Select a vehicle first.");
      return;
    }
    if (chassisLast4.trim() && !/^[A-Za-z0-9]{4}$/.test(chassisLast4.trim())) {
      setError("Chassis last 4 must be exactly 4 alphanumeric characters.");
      return;
    }
    if (engineLast4.trim() && !/^[A-Za-z0-9]{4}$/.test(engineLast4.trim())) {
      setError("Engine last 4 must be exactly 4 alphanumeric characters.");
      return;
    }
    setSavingSpec(true);
    setError(null);
    try {
      await transportApi.upsertVehicleSpec({
        vehicle_id: specVehicleId,
        ownership_type: ownershipType,
        fuel_type: fuelType,
        make_model: makeModel.trim() || null,
        model_year: modelYear.trim() ? Number(modelYear) : null,
        chassis_last4: chassisLast4.trim() ? chassisLast4.trim().toUpperCase() : null,
        engine_last4: engineLast4.trim() ? engineLast4.trim().toUpperCase() : null,
        wheelchair_accessible: wheelchairAccessible,
        cctv_installed: cctvInstalled,
        gps_device_ref: gpsDeviceRef.trim() || null,
        zone_id: specZoneId || null,
        campus_code: specCampus.trim(),
      });
      setNotice("Vehicle fleet specification updated.");
      setRefreshTick((n) => n + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update vehicle spec.");
    } finally {
      setSavingSpec(false);
    }
  }

  async function handleRecordMaintenance(e: React.FormEvent) {
    e.preventDefault();
    if (!maintVehicleId || maintDesc.trim().length < 3) {
      setError("Select a vehicle and enter a maintenance description (min 3 characters).");
      return;
    }
    if (maintReceiptKey.trim() && !isValidPrivateVaultKey(maintReceiptKey)) {
      setError("Receipt vault key must be a private relative vault key (no URLs, leading slash, or '..').");
      return;
    }
    setSavingMaint(true);
    setError(null);
    try {
      await transportApi.recordMaintenance({
        vehicle_id: maintVehicleId,
        maintenance_type: maintType,
        description: maintDesc.trim(),
        vendor_name: maintVendor.trim() || undefined,
        cost_paise: Math.round(Number(maintCostRs || "0") * 100),
        odometer_km: maintOdometer.trim() ? Number(maintOdometer) : undefined,
        next_service_due_on: maintNextDue.trim() || undefined,
        receipt_vault_key: maintReceiptKey.trim() || undefined,
        status: maintStatus,
        idempotency_key: generateIdempotencyKey("maint"),
      });
      setNotice("Maintenance log recorded.");
      setMaintDesc("");
      setMaintVendor("");
      setMaintCostRs("0");
      setMaintReceiptKey("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record maintenance log.");
    } finally {
      setSavingMaint(false);
    }
  }

  async function handleRecordFuel(e: React.FormEvent) {
    e.preventDefault();
    const qty = Number(fuelQty);
    const costPaise = Math.round(Number(fuelCostRs) * 100);
    const odo = Number(fuelOdometer);
    if (!fuelVehicleId || !(qty > 0) || !(costPaise > 0) || !Number.isFinite(odo) || odo < 0) {
      setError("Provide vehicle, positive fuel quantity, positive cost, and valid odometer reading.");
      return;
    }
    if (fuelReceiptKey.trim() && !isValidPrivateVaultKey(fuelReceiptKey)) {
      setError("Receipt vault key must be a private relative vault key (no URLs, leading slash, or '..').");
      return;
    }
    setSavingFuel(true);
    setError(null);
    try {
      const res = await transportApi.recordFuelLog({
        vehicle_id: fuelVehicleId,
        fuel_type: fuelLogType,
        quantity_units: qty,
        total_cost_paise: costPaise,
        odometer_km: odo,
        vendor_name: fuelVendor.trim() || undefined,
        receipt_vault_key: fuelReceiptKey.trim() || undefined,
        idempotency_key: generateIdempotencyKey("fuel"),
      });
      setLastFuelResult(res);
      setNotice("Append-only fuel log recorded and vehicle odometer advanced.");
      setFuelQty("");
      setFuelCostRs("");
      setFuelReceiptKey("");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record fuel log.");
    } finally {
      setSavingFuel(false);
    }
  }

  async function handleIssueGps(vehicleId: string) {
    setBusyVehicleId(vehicleId);
    setError(null);
    try {
      const cred = await transportApi.issueGpsCredential(vehicleId);
      setIssuedCredential(cred);
      setNotice(`GPS device credential issued (version ${cred.key_version}). Copy it now — it is shown once.`);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to issue GPS credential.");
    } finally {
      setBusyVehicleId(null);
    }
  }

  async function handleDisableGps(vehicleId: string) {
    setBusyVehicleId(vehicleId);
    setError(null);
    try {
      await transportApi.disableGpsCredential(vehicleId);
      if (issuedCredential?.vehicle_id === vehicleId) setIssuedCredential(null);
      setNotice("GPS device credential disabled and all prior tokens invalidated.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to disable GPS credential.");
    } finally {
      setBusyVehicleId(null);
    }
  }

  const vehicles = snapshot?.vehicles ?? [];
  const staff = snapshot?.staff ?? [];

  return (
    <div>
      <div className="trn-header">
        <div>
          <h1 className="trn-title">Vehicles, Crew &amp; Maintenance</h1>
          <p className="trn-subtitle">
            Fleet specifications, driver &amp; attendant roster, maintenance &amp; fuel logs, and per-vehicle GPS device credentials.
          </p>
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
          aria-selected={tab === "vehicles"}
          className="trn-tab"
          onClick={() => setTab("vehicles")}
        >
          Vehicles &amp; Specs ({vehicles.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "crew"}
          className="trn-tab"
          onClick={() => setTab("crew")}
        >
          Drivers &amp; Attendants ({staff.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "maintenance"}
          className="trn-tab"
          onClick={() => setTab("maintenance")}
        >
          Maintenance &amp; Fuel
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "gps"}
          className="trn-tab"
          onClick={() => setTab("gps")}
        >
          GPS Device Credentials
        </button>
      </div>

      {tab === "vehicles" ? (
        <div className="trn-grid-2">
          <TrnCard title="Registered Fleet Vehicles" subtitle="Active school buses and vans in this tenant">
            {loading ? (
              <TrnEmpty title="Loading vehicles…" />
            ) : vehicles.length === 0 ? (
              <TrnEmpty title="No vehicles registered" />
            ) : (
              <div className="trn-table-wrap">
                <table className="trn-table">
                  <thead>
                    <tr>
                      <th>Registration</th>
                      <th>Route Label</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vehicles.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{v.reg_no}</div>
                          <div className="trn-help trn-mono">{v.id.slice(0, 8)}</div>
                        </td>
                        <td>{v.route_label ?? "—"}</td>
                        <td>
                          <button
                            type="button"
                            className="trn-btn trn-btn-secondary trn-btn-sm"
                            onClick={() => setSpecVehicleId(v.id)}
                          >
                            Edit Spec
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </TrnCard>

          <TrnCard
            title="Update Vehicle Specification"
            subtitle="Odometer is intentionally read-only here — only append-only fuel logs advance odometer."
          >
            <form onSubmit={handleSaveSpec} className="trn-form-grid">
              <label className="trn-field">
                <span className="trn-label">Vehicle *</span>
                <select
                  className="trn-select"
                  value={specVehicleId}
                  onChange={(e) => setSpecVehicleId(e.target.value)}
                  required
                >
                  <option value="">Select vehicle</option>
                  {vehicles.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.reg_no}
                    </option>
                  ))}
                </select>
              </label>

              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Ownership</span>
                  <select
                    className="trn-select"
                    value={ownershipType}
                    onChange={(e) => setOwnershipType(e.target.value as "owned" | "leased" | "contracted")}
                  >
                    <option value="owned">Owned</option>
                    <option value="leased">Leased</option>
                    <option value="contracted">Contracted</option>
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Fuel Type</span>
                  <select
                    className="trn-select"
                    value={fuelType}
                    onChange={(e) =>
                      setFuelType(e.target.value as "diesel" | "petrol" | "cng" | "electric" | "hybrid")
                    }
                  >
                    <option value="diesel">Diesel</option>
                    <option value="petrol">Petrol</option>
                    <option value="cng">CNG</option>
                    <option value="electric">Electric</option>
                    <option value="hybrid">Hybrid</option>
                  </select>
                </label>
              </div>

              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Make / Model</span>
                  <input
                    className="trn-input"
                    value={makeModel}
                    onChange={(e) => setMakeModel(e.target.value)}
                    placeholder="Tata Starbus Ultra"
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Model Year</span>
                  <input
                    type="number"
                    min="1990"
                    max="2100"
                    className="trn-input"
                    value={modelYear}
                    onChange={(e) => setModelYear(e.target.value)}
                    placeholder="2024"
                  />
                </label>
              </div>

              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Chassis Last 4</span>
                  <input
                    className="trn-input trn-mono"
                    maxLength={4}
                    value={chassisLast4}
                    onChange={(e) => setChassisLast4(e.target.value)}
                    placeholder="A1B2"
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Engine Last 4</span>
                  <input
                    className="trn-input trn-mono"
                    maxLength={4}
                    value={engineLast4}
                    onChange={(e) => setEngineLast4(e.target.value)}
                    placeholder="9X8Y"
                  />
                </label>
              </div>

              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Distance Zone</span>
                  <select className="trn-select" value={specZoneId} onChange={(e) => setSpecZoneId(e.target.value)}>
                    <option value="">None</option>
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.code} — {z.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Campus Code</span>
                  <input
                    className="trn-input"
                    value={specCampus}
                    onChange={(e) => setSpecCampus(e.target.value)}
                    placeholder="MAIN"
                  />
                </label>
              </div>

              <label className="trn-field">
                <span className="trn-label">GPS Device Reference</span>
                <input
                  className="trn-input"
                  value={gpsDeviceRef}
                  onChange={(e) => setGpsDeviceRef(e.target.value)}
                  placeholder="AIS140-UNIT-04"
                />
              </label>

              <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap" }}>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.875rem" }}>
                  <input
                    type="checkbox"
                    checked={wheelchairAccessible}
                    onChange={(e) => setWheelchairAccessible(e.target.checked)}
                  />
                  Wheelchair Accessible
                </label>
                <label style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem", fontSize: "0.875rem" }}>
                  <input
                    type="checkbox"
                    checked={cctvInstalled}
                    onChange={(e) => setCctvInstalled(e.target.checked)}
                  />
                  CCTV Installed
                </label>
              </div>

              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingSpec}>
                  {savingSpec ? "Saving…" : "Save Vehicle Spec"}
                </button>
              </div>
            </form>
          </TrnCard>
        </div>
      ) : null}

      {tab === "crew" ? (
        <TrnCard title="Drivers & Attendants" subtitle="Transport crew assigned to vehicles and active routes">
          {staff.length === 0 ? (
            <TrnEmpty title="No transport crew found" />
          ) : (
            <div className="trn-table-wrap">
              <table className="trn-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Role</th>
                    <th>Assigned Vehicle</th>
                    <th>Assigned Routes</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((member) => {
                    const vehicle = vehicles.find((v) => v.id === member.vehicle_id);
                    const assignedRoutes = (snapshot?.routes ?? []).filter(
                      (r) => r.driver_id === member.id || r.attendant_id === member.id,
                    );
                    return (
                      <tr key={member.id}>
                        <td style={{ fontWeight: 600 }}>{member.full_name}</td>
                        <td>
                          <TrnBadge tone={member.role === "driver" ? "info" : "neutral"}>
                            {member.role}
                          </TrnBadge>
                        </td>
                        <td>{vehicle ? vehicle.reg_no : "Unassigned"}</td>
                        <td>
                          {assignedRoutes.length === 0
                            ? "None"
                            : assignedRoutes.map((r) => r.route_code).join(", ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TrnCard>
      ) : null}

      {tab === "maintenance" ? (
        <div className="trn-grid-2">
          <TrnCard
            title="Record Maintenance Log"
            subtitle="Track preventive service, repairs, inspections, and next service due dates"
          >
            <form onSubmit={handleRecordMaintenance} className="trn-form-grid">
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Vehicle *</span>
                  <select
                    className="trn-select"
                    value={maintVehicleId}
                    onChange={(e) => setMaintVehicleId(e.target.value)}
                    required
                  >
                    <option value="">Select vehicle</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.reg_no}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Type</span>
                  <select
                    className="trn-select"
                    value={maintType}
                    onChange={(e) =>
                      setMaintType(
                        e.target.value as
                          | "preventive"
                          | "repair"
                          | "breakdown"
                          | "inspection"
                          | "tyre"
                          | "battery"
                          | "other",
                      )
                    }
                  >
                    <option value="preventive">Preventive</option>
                    <option value="repair">Repair</option>
                    <option value="breakdown">Breakdown</option>
                    <option value="inspection">Inspection</option>
                    <option value="tyre">Tyre</option>
                    <option value="battery">Battery</option>
                    <option value="other">Other</option>
                  </select>
                </label>
              </div>
              <label className="trn-field">
                <span className="trn-label">Description *</span>
                <textarea
                  className="trn-textarea"
                  rows={2}
                  value={maintDesc}
                  onChange={(e) => setMaintDesc(e.target.value)}
                  placeholder="Brake pad replacement and quarterly safety inspection"
                  required
                />
              </label>
              <div className="trn-form-grid trn-form-grid-3">
                <label className="trn-field">
                  <span className="trn-label">Cost (INR)</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="trn-input"
                    value={maintCostRs}
                    onChange={(e) => setMaintCostRs(e.target.value)}
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Odometer (km)</span>
                  <input
                    type="number"
                    min="0"
                    className="trn-input"
                    value={maintOdometer}
                    onChange={(e) => setMaintOdometer(e.target.value)}
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Status</span>
                  <select
                    className="trn-select"
                    value={maintStatus}
                    onChange={(e) =>
                      setMaintStatus(e.target.value as "open" | "in_progress" | "completed" | "cancelled")
                    }
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </label>
              </div>
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Vendor Name</span>
                  <input
                    className="trn-input"
                    value={maintVendor}
                    onChange={(e) => setMaintVendor(e.target.value)}
                    placeholder="Authorized Service Center"
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Next Service Due</span>
                  <input
                    type="date"
                    className="trn-input"
                    value={maintNextDue}
                    onChange={(e) => setMaintNextDue(e.target.value)}
                  />
                </label>
              </div>
              <label className="trn-field">
                <span className="trn-label">Receipt Vault Key (Optional)</span>
                <input
                  className="trn-input trn-mono"
                  value={maintReceiptKey}
                  onChange={(e) => setMaintReceiptKey(e.target.value)}
                  placeholder="vault/transport/maint-2026-001.pdf"
                />
                <span className="trn-help">Private relative vault key only (never a public URL).</span>
              </label>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingMaint}>
                  {savingMaint ? "Recording…" : "Record Maintenance"}
                </button>
              </div>
            </form>
          </TrnCard>

          <TrnCard
            title="Append-Only Fuel Log"
            subtitle="Monotonic odometer validation — advances the vehicle's official odometer reading"
          >
            <form onSubmit={handleRecordFuel} className="trn-form-grid">
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Vehicle *</span>
                  <select
                    className="trn-select"
                    value={fuelVehicleId}
                    onChange={(e) => setFuelVehicleId(e.target.value)}
                    required
                  >
                    <option value="">Select vehicle</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.reg_no}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="trn-field">
                  <span className="trn-label">Fuel Type</span>
                  <select
                    className="trn-select"
                    value={fuelLogType}
                    onChange={(e) => setFuelLogType(e.target.value as "diesel" | "petrol" | "cng" | "electric")}
                  >
                    <option value="diesel">Diesel</option>
                    <option value="petrol">Petrol</option>
                    <option value="cng">CNG</option>
                    <option value="electric">Electric (kWh)</option>
                  </select>
                </label>
              </div>
              <div className="trn-form-grid trn-form-grid-3">
                <label className="trn-field">
                  <span className="trn-label">Quantity (L / kg / kWh) *</span>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    className="trn-input"
                    value={fuelQty}
                    onChange={(e) => setFuelQty(e.target.value)}
                    required
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Total Cost (INR) *</span>
                  <input
                    type="number"
                    step="0.01"
                    min="1"
                    className="trn-input"
                    value={fuelCostRs}
                    onChange={(e) => setFuelCostRs(e.target.value)}
                    required
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Odometer (km) *</span>
                  <input
                    type="number"
                    min="0"
                    className="trn-input"
                    value={fuelOdometer}
                    onChange={(e) => setFuelOdometer(e.target.value)}
                    required
                  />
                </label>
              </div>
              <div className="trn-form-grid trn-form-grid-2">
                <label className="trn-field">
                  <span className="trn-label">Fuel Station / Vendor</span>
                  <input
                    className="trn-input"
                    value={fuelVendor}
                    onChange={(e) => setFuelVendor(e.target.value)}
                    placeholder="IOCL Highway Pump"
                  />
                </label>
                <label className="trn-field">
                  <span className="trn-label">Receipt Vault Key</span>
                  <input
                    className="trn-input trn-mono"
                    value={fuelReceiptKey}
                    onChange={(e) => setFuelReceiptKey(e.target.value)}
                    placeholder="vault/transport/fuel-2026-014.pdf"
                  />
                </label>
              </div>
              <div>
                <button type="submit" className="trn-btn trn-btn-primary" disabled={savingFuel}>
                  {savingFuel ? "Recording…" : "Record Fuel Log"}
                </button>
              </div>
            </form>

            {lastFuelResult ? (
              <div style={{ marginTop: "1rem" }}>
                <TrnBanner tone="info">
                  <div>
                    <strong>Computed Fuel Efficiency:</strong>{" "}
                    {lastFuelResult.delta_km !== null ? `Δ ${lastFuelResult.delta_km} km` : "First reading"}
                    {lastFuelResult.km_per_unit ? ` · ${lastFuelResult.km_per_unit.toFixed(2)} km/unit` : ""}
                    {lastFuelResult.cost_per_km_paise
                      ? ` · ${formatInrFromPaise(lastFuelResult.cost_per_km_paise)}/km`
                      : ""}
                  </div>
                </TrnBanner>
              </div>
            ) : null}
          </TrnCard>
        </div>
      ) : null}

      {tab === "gps" ? (
        <TrnCard
          title="Per-Vehicle GPS Device Credentials"
          subtitle="Issue, rotate, or disable HMAC device credentials for /api/device/transport-gps. Tokens are shown once and never stored."
        >
          {issuedCredential ? (
            <TrnBanner tone="warning" onDismiss={() => setIssuedCredential(null)}>
              <div style={{ display: "grid", gap: "0.35rem" }}>
                <strong>
                  One-Time Device Credential (Key Version {issuedCredential.key_version})
                </strong>
                <div className="trn-mono" style={{ wordBreak: "break-all", fontSize: "0.8125rem" }}>
                  {issuedCredential.credential}
                </div>
                <span className="trn-help">
                  Store this token in the vehicle&apos;s GPS unit now. It cannot be retrieved again; rotating issues a new version and invalidates old tokens.
                </span>
              </div>
            </TrnBanner>
          ) : null}

          {vehicles.length === 0 ? (
            <TrnEmpty title="No vehicles registered" />
          ) : (
            <div className="trn-table-wrap">
              <table className="trn-table">
                <thead>
                  <tr>
                    <th>Vehicle</th>
                    <th>Route</th>
                    <th>Device Lifecycle</th>
                  </tr>
                </thead>
                <tbody>
                  {vehicles.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{v.reg_no}</div>
                        <div className="trn-help trn-mono">{v.id}</div>
                      </td>
                      <td>{v.route_label ?? "—"}</td>
                      <td>
                        <div className="trn-actions">
                          <button
                            type="button"
                            className="trn-btn trn-btn-primary trn-btn-sm"
                            disabled={busyVehicleId === v.id}
                            onClick={() => handleIssueGps(v.id)}
                          >
                            Issue / Rotate Token
                          </button>
                          <button
                            type="button"
                            className="trn-btn trn-btn-danger trn-btn-sm"
                            disabled={busyVehicleId === v.id}
                            onClick={() => handleDisableGps(v.id)}
                          >
                            Disable Device
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </TrnCard>
      ) : null}
    </div>
  );
}
