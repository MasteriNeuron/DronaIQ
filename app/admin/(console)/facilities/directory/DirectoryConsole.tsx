"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, FileCheck2, Package, Plus, RefreshCw, ShieldAlert } from "lucide-react";
import {
  facilitiesApi,
  formatPaiseInr,
  isUuid,
  rupeesToPaise,
  type FacilityAsset,
  type FacilityCondition,
  type FacilityLocation,
  type ServiceContract,
} from "../_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  formatFacDate,
  formatFacDateTime,
  statusTone,
} from "../_components/FacilitiesUI";

type DirectoryTab = "locations" | "assets" | "contracts";

export default function DirectoryConsole() {
  const [tab, setTab] = useState<DirectoryTab>("locations");
  const [locations, setLocations] = useState<FacilityLocation[]>([]);
  const [selectedLoc, setSelectedLoc] = useState<FacilityLocation | null>(null);
  const [assets, setAssets] = useState<FacilityAsset[]>([]);
  const [contracts, setContracts] = useState<ServiceContract[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [locKindFilter, setLocKindFilter] = useState("");
  const [locCondFilter, setLocCondFilter] = useState("");
  const [assetSearch, setAssetSearch] = useState("");
  const [warrantyDays, setWarrantyDays] = useState("");
  const [contractExpiring, setContractExpiring] = useState("");

  // Create location form
  const [locCode, setLocCode] = useState("");
  const [locName, setLocName] = useState("");
  const [locKind, setLocKind] = useState<FacilityLocation["kind"]>("room");
  const [locParentId, setLocParentId] = useState("");
  const [locFloor, setLocFloor] = useState("");
  const [locCapacity, setLocCapacity] = useState("");
  const [locUseType, setLocUseType] = useState("");
  const [locSafetyCritical, setLocSafetyCritical] = useState(false);

  // Condition update form
  const [condValue, setCondValue] = useState<FacilityCondition>("fair");
  const [condNote, setCondNote] = useState("");

  // Create contract form
  const [conKind, setConKind] = useState<ServiceContract["kind"]>("amc");
  const [conTitle, setConTitle] = useState("");
  const [conVendorId, setConVendorId] = useState("");
  const [conAssetId, setConAssetId] = useState("");
  const [conLocationId, setConLocationId] = useState("");
  const [conStartsOn, setConStartsOn] = useState("");
  const [conEndsOn, setConEndsOn] = useState("");
  const [conCostRs, setConCostRs] = useState("");
  const [conDocRef, setConDocRef] = useState("");

  const [submitting, setSubmitting] = useState(false);

  const loadLocations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await facilitiesApi.locations.list({
        kind: locKindFilter || undefined,
        condition: locCondFilter || undefined,
        limit: 100,
      });
      setLocations(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [locKindFilter, locCondFilter]);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const days = warrantyDays.trim() ? Number(warrantyDays.trim()) : undefined;
      const res = await facilitiesApi.assets.list({
        q: assetSearch.trim() || undefined,
        warranty_expiring_days: days && Number.isFinite(days) ? days : undefined,
        limit: 100,
      });
      setAssets(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [assetSearch, warrantyDays]);

  const loadContracts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const days = contractExpiring.trim() ? Number(contractExpiring.trim()) : undefined;
      const res = await facilitiesApi.contracts.list({
        expiring_days: days && Number.isFinite(days) ? days : undefined,
      });
      setContracts(res.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [contractExpiring]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        if (tab === "locations") {
          const res = await facilitiesApi.locations.list({ limit: 100 });
          if (active) setLocations(res.items ?? []);
        } else if (tab === "assets") {
          const res = await facilitiesApi.assets.list({ limit: 100 });
          if (active) setAssets(res.items ?? []);
        } else {
          const res = await facilitiesApi.contracts.list();
          if (active) setContracts(res.items ?? []);
        }
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [tab]);

  const inspectLocation = async (id: string) => {
    setError(null);
    try {
      const detail = await facilitiesApi.locations.get(id);
      setSelectedLoc(detail);
      setCondValue(detail.condition);
    } catch (err) {
      setError(err);
    }
  };

  const handleCreateLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        kind: locKind,
        code: locCode.trim(),
        name: locName.trim(),
        safety_critical: locSafetyCritical,
      };
      if (locParentId.trim() && isUuid(locParentId)) body.parent_id = locParentId.trim();
      if (locFloor.trim() !== "") body.floor_no = Number(locFloor);
      if (locCapacity.trim() !== "") body.capacity = Number(locCapacity);
      if (locUseType.trim()) body.use_type = locUseType.trim();

      await facilitiesApi.locations.create(body);
      setNotice(`Location "${locName.trim()}" (${locCode.trim()}) created.`);
      setLocCode("");
      setLocName("");
      setLocFloor("");
      setLocCapacity("");
      setLocUseType("");
      setLocSafetyCritical(false);
      await loadLocations();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateCondition = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoc) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.locations.setCondition(selectedLoc.id, {
        condition: condValue,
        note: condNote.trim() || undefined,
      });
      setNotice(`Condition for ${selectedLoc.name} updated to ${condValue}.`);
      setCondNote("");
      await inspectLocation(selectedLoc.id);
      await loadLocations();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLocationStatus = async (loc: FacilityLocation) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const nextStatus = loc.status === "active" ? "closed" : "active";
      await facilitiesApi.locations.update(loc.id, {
        status: nextStatus,
        expected_version: loc.version,
      });
      setNotice(`${loc.name} status updated to ${nextStatus}.`);
      await inspectLocation(loc.id);
      await loadLocations();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        kind: conKind,
        title: conTitle.trim(),
        vendor_id: conVendorId.trim(),
        starts_on: conStartsOn,
        ends_on: conEndsOn,
        cost_paise: rupeesToPaise(conCostRs),
      };
      if (conAssetId.trim() && isUuid(conAssetId)) body.asset_id = conAssetId.trim();
      if (conLocationId.trim() && isUuid(conLocationId)) body.location_id = conLocationId.trim();
      if (conDocRef.trim()) body.document_ref = conDocRef.trim();

      await facilitiesApi.contracts.create(body);
      setNotice(`Service contract "${conTitle.trim()}" registered.`);
      setConTitle("");
      setConVendorId("");
      setConAssetId("");
      setConLocationId("");
      setConCostRs("");
      setConDocRef("");
      await loadContracts();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEndContract = async (c: ServiceContract) => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.contracts.update(c.id, { status: c.status === "active" ? "ended" : "active" });
      setNotice(`Contract "${c.title}" updated.`);
      await loadContracts();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="fac-hero">
        <div className="fac-hero-top">
          <div>
            <span className="fac-eyebrow">
              <Building2 size={13} aria-hidden />
              Facility Directory &amp; M17 Asset Register
            </span>
            <h1 className="fac-hero-title fac-display">Spaces, Assets &amp; AMC Contracts</h1>
            <p className="fac-hero-subtitle">
              Manage buildings, floors, rooms, condition ratings, M17 equipment warranty/AMC coverage, and active
              maintenance contracts without duplicating the M17 asset ledger.
            </p>
          </div>
        </div>
      </section>

      <div className="fac-tabs" role="tablist" aria-label="Directory views">
        <button type="button" className="fac-tab" data-active={tab === "locations"} onClick={() => setTab("locations")}>
          <Building2 size={15} aria-hidden />
          Locations ({locations.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "assets"} onClick={() => setTab("assets")}>
          <Package size={15} aria-hidden />
          M17 Maintained Assets ({assets.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "contracts"} onClick={() => setTab("contracts")}>
          <FileCheck2 size={15} aria-hidden />
          AMC &amp; Warranty Contracts ({contracts.length})
        </button>
      </div>

      {notice ? <FacBanner tone="success">{notice}</FacBanner> : null}
      <FacErrorNotice
        error={error}
        onRetry={() => {
          if (tab === "locations") void loadLocations();
          else if (tab === "assets") void loadAssets();
          else void loadContracts();
        }}
      />

      {tab === "locations" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Campus Locations</h2>
                <p className="fac-card-desc">Click any location to inspect condition, compliance, and history.</p>
              </div>
              <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap" }}>
                <select
                  className="fac-select"
                  style={{ width: "auto" }}
                  aria-label="Filter by location kind"
                  value={locKindFilter}
                  onChange={(e) => setLocKindFilter(e.target.value)}
                >
                  <option value="">All kinds</option>
                  <option value="building">Building</option>
                  <option value="floor">Floor</option>
                  <option value="room">Room</option>
                  <option value="area">Area</option>
                  <option value="outdoor">Outdoor</option>
                </select>
                <select
                  className="fac-select"
                  style={{ width: "auto" }}
                  aria-label="Filter by condition"
                  value={locCondFilter}
                  onChange={(e) => setLocCondFilter(e.target.value)}
                >
                  <option value="">All conditions</option>
                  <option value="good">Good</option>
                  <option value="fair">Fair</option>
                  <option value="poor">Poor</option>
                  <option value="unsafe">Unsafe</option>
                </select>
                <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadLocations()}>
                  <RefreshCw size={14} aria-hidden />
                </button>
              </div>
            </div>

            {loading ? (
              <div className="fac-skeleton" style={{ height: 180 }} />
            ) : locations.length === 0 ? (
              <FacEmptyState
                icon={<Building2 size={22} aria-hidden />}
                title="No locations found"
                description="Register a building, floor, room, or outdoor area to start tracking facilities."
              />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Code &amp; Name</th>
                      <th>Kind</th>
                      <th>Condition</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {locations.map((loc) => (
                      <tr
                        key={loc.id}
                        style={{ cursor: "pointer", background: selectedLoc?.id === loc.id ? "rgba(210,166,74,0.08)" : undefined }}
                        onClick={() => void inspectLocation(loc.id)}
                      >
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{loc.name}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>
                            {loc.code}
                            {loc.safety_critical ? " · Safety-critical" : ""}
                          </div>
                        </td>
                        <td>{loc.kind}</td>
                        <td>
                          <FacBadge tone={statusTone(loc.condition)}>{loc.condition}</FacBadge>
                        </td>
                        <td>
                          <FacBadge tone={statusTone(loc.status)}>{loc.status}</FacBadge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            {selectedLoc ? (
              <section className="fac-card">
                <div className="fac-card-header">
                  <div>
                    <h2 className="fac-card-title fac-display">{selectedLoc.name}</h2>
                    <p className="fac-card-desc">
                      Code {selectedLoc.code} · {selectedLoc.kind} · v{selectedLoc.version} · Open WOs:{" "}
                      {selectedLoc.open_work_orders ?? 0}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="fac-btn fac-btn-secondary fac-btn-sm"
                    disabled={submitting}
                    onClick={() => void handleToggleLocationStatus(selectedLoc)}
                  >
                    {selectedLoc.status === "active" ? "Close Space" : "Reopen Space"}
                  </button>
                </div>

                {selectedLoc.open_downtime && selectedLoc.open_downtime.length > 0 ? (
                  <FacBanner tone="danger" title="Active downtime">
                    {selectedLoc.open_downtime.map((d) => `${d.impact}: ${d.reason} (since ${formatFacDateTime(d.started_at)})`).join(" | ")}
                  </FacBanner>
                ) : null}

                <form onSubmit={(e) => void handleUpdateCondition(e)} className="fac-form-grid">
                  <div className="fac-field">
                    <label className="fac-label" htmlFor="loc-cond">
                      Update Condition
                    </label>
                    <select
                      id="loc-cond"
                      className="fac-select"
                      value={condValue}
                      onChange={(e) => setCondValue(e.target.value as FacilityCondition)}
                    >
                      <option value="good">Good</option>
                      <option value="fair">Fair</option>
                      <option value="poor">Poor</option>
                      <option value="unsafe">Unsafe (Triggers Alert)</option>
                    </select>
                  </div>
                  <div className="fac-field">
                    <label className="fac-label" htmlFor="loc-cond-note">
                      Assessment Note
                    </label>
                    <input
                      id="loc-cond-note"
                      className="fac-input"
                      placeholder="Inspection finding or hazard note"
                      value={condNote}
                      onChange={(e) => setCondNote(e.target.value)}
                    />
                  </div>
                  <div className="fac-field fac-field-full">
                    <button type="submit" className="fac-btn fac-btn-primary fac-btn-sm" disabled={submitting}>
                      <ShieldAlert size={14} aria-hidden />
                      Save Condition Rating
                    </button>
                  </div>
                </form>

                {selectedLoc.history && selectedLoc.history.length > 0 ? (
                  <div>
                    <div className="fac-label" style={{ marginBottom: "0.45rem" }}>
                      Recent History
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: "0.4rem", fontSize: "0.8rem" }}>
                      {selectedLoc.history.slice(0, 6).map((h, i) => (
                        <div key={`${h.at}-${i}`} style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                          <span style={{ fontWeight: 600 }}>{h.kind.replace(/_/g, " ")}</span>
                          <span style={{ color: "var(--fac-muted)" }}>{formatFacDateTime(h.at)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}

            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">
                    <Plus size={16} aria-hidden />
                    Register Location
                  </h2>
                  <p className="fac-card-desc">Add a building, floor, room, laboratory, or outdoor facility.</p>
                </div>
              </div>
              <form onSubmit={(e) => void handleCreateLocation(e)} className="fac-form-grid">
                <div className="fac-field">
                  <label className="fac-label" htmlFor="new-loc-code">
                    Location Code *
                  </label>
                  <input
                    id="new-loc-code"
                    className="fac-input"
                    required
                    placeholder="e.g. BLK-A-204"
                    value={locCode}
                    onChange={(e) => setLocCode(e.target.value)}
                  />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="new-loc-name">
                    Name *
                  </label>
                  <input
                    id="new-loc-name"
                    className="fac-input"
                    required
                    placeholder="Chemistry Lab 2"
                    value={locName}
                    onChange={(e) => setLocName(e.target.value)}
                  />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="new-loc-kind">
                    Kind
                  </label>
                  <select
                    id="new-loc-kind"
                    className="fac-select"
                    value={locKind}
                    onChange={(e) => setLocKind(e.target.value as FacilityLocation["kind"])}
                  >
                    <option value="building">Building</option>
                    <option value="floor">Floor</option>
                    <option value="room">Room</option>
                    <option value="area">Area</option>
                    <option value="outdoor">Outdoor</option>
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="new-loc-parent">
                    Parent Location (optional)
                  </label>
                  <select
                    id="new-loc-parent"
                    className="fac-select"
                    value={locParentId}
                    onChange={(e) => setLocParentId(e.target.value)}
                  >
                    <option value="">None (top-level)</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} — {l.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="new-loc-floor">
                    Floor #
                  </label>
                  <input
                    id="new-loc-floor"
                    type="number"
                    className="fac-input"
                    placeholder="0"
                    value={locFloor}
                    onChange={(e) => setLocFloor(e.target.value)}
                  />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="new-loc-cap">
                    Capacity
                  </label>
                  <input
                    id="new-loc-cap"
                    type="number"
                    min={0}
                    className="fac-input"
                    placeholder="40"
                    value={locCapacity}
                    onChange={(e) => setLocCapacity(e.target.value)}
                  />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="new-loc-use">
                    Use Type
                  </label>
                  <input
                    id="new-loc-use"
                    className="fac-input"
                    placeholder="Lab / Classroom / Utility"
                    value={locUseType}
                    onChange={(e) => setLocUseType(e.target.value)}
                  />
                </div>
                <div className="fac-field" style={{ justifyContent: "flex-end" }}>
                  <label className="fac-checkbox-row">
                    <input
                      type="checkbox"
                      checked={locSafetyCritical}
                      onChange={(e) => setLocSafetyCritical(e.target.checked)}
                    />
                    Safety-critical space
                  </label>
                </div>
                <div className="fac-field fac-field-full">
                  <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                    Create Location
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "assets" ? (
        <section className="fac-card">
          <div className="fac-card-header">
            <div>
              <h2 className="fac-card-title fac-display">M17 Asset Register — Maintenance View</h2>
              <p className="fac-card-desc">Read-only view from M17 showing warranty/AMC expiry, open work orders, and downtime.</p>
            </div>
            <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
              <input
                className="fac-input"
                style={{ width: "210px" }}
                placeholder="Search asset tag or name"
                value={assetSearch}
                onChange={(e) => setAssetSearch(e.target.value)}
              />
              <input
                type="number"
                min={1}
                className="fac-input"
                style={{ width: "160px" }}
                placeholder="Warranty ≤ days"
                value={warrantyDays}
                onChange={(e) => setWarrantyDays(e.target.value)}
              />
              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadAssets()}>
                Apply
              </button>
            </div>
          </div>

          {loading ? (
            <div className="fac-skeleton" style={{ height: 180 }} />
          ) : assets.length === 0 ? (
            <FacEmptyState
              icon={<Package size={22} aria-hidden />}
              title="No maintained M17 assets matched"
              description="Adjust your search or warranty filter, or verify M17 assets exist for your campus."
            />
          ) : (
            <div className="fac-table-wrap">
              <table className="fac-table">
                <thead>
                  <tr>
                    <th>Asset Tag &amp; Name</th>
                    <th>Location</th>
                    <th>Warranty</th>
                    <th>AMC</th>
                    <th>Open WOs</th>
                    <th>State</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{a.name}</div>
                        <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>
                          {a.asset_tag} {a.brand_model ? `· ${a.brand_model}` : ""}
                        </div>
                      </td>
                      <td>{a.location_label ?? "—"}</td>
                      <td className="fac-tabular">
                        {formatFacDate(a.warranty_expires_on)}
                        {a.warranty_days_left !== null && a.warranty_days_left !== undefined ? (
                          <div style={{ fontSize: "0.73rem", color: a.warranty_days_left <= 30 ? "var(--fac-coral)" : "var(--fac-muted)" }}>
                            {a.warranty_days_left}d left
                          </div>
                        ) : null}
                      </td>
                      <td className="fac-tabular">
                        {formatFacDate(a.amc_expires_on)}
                        {a.amc_days_left !== null && a.amc_days_left !== undefined ? (
                          <div style={{ fontSize: "0.73rem", color: a.amc_days_left <= 30 ? "var(--fac-amber)" : "var(--fac-muted)" }}>
                            {a.amc_days_left}d left
                          </div>
                        ) : null}
                      </td>
                      <td className="fac-tabular">{a.open_work_orders}</td>
                      <td>
                        {a.down ? <FacBadge tone="coral">Down</FacBadge> : <FacBadge tone={statusTone(a.status)}>{a.status}</FacBadge>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {tab === "contracts" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">AMC &amp; Warranty Contracts</h2>
                <p className="fac-card-desc">Track vendor coverage windows, renewal countdowns, and contract value.</p>
              </div>
              <div style={{ display: "flex", gap: "0.45rem" }}>
                <input
                  type="number"
                  min={1}
                  className="fac-input"
                  style={{ width: "155px" }}
                  placeholder="Expiring ≤ days"
                  value={contractExpiring}
                  onChange={(e) => setContractExpiring(e.target.value)}
                />
                <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadContracts()}>
                  Filter
                </button>
              </div>
            </div>

            {loading ? (
              <div className="fac-skeleton" style={{ height: 180 }} />
            ) : contracts.length === 0 ? (
              <FacEmptyState
                icon={<FileCheck2 size={22} aria-hidden />}
                title="No service contracts found"
                description="Register an AMC, warranty, or service contract to track coverage and renewal alerts."
              />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Contract</th>
                      <th>Coverage Window</th>
                      <th>Value</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contracts.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{c.title}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>
                            {c.kind.toUpperCase()} {c.vendor ? `· ${c.vendor}` : ""}
                          </div>
                        </td>
                        <td className="fac-tabular">
                          {formatFacDate(c.starts_on)} – {formatFacDate(c.ends_on)}
                          {c.days_left !== undefined ? (
                            <div style={{ fontSize: "0.73rem", color: c.days_left <= 30 ? "var(--fac-coral)" : "var(--fac-muted)" }}>
                              {c.days_left}d remaining
                            </div>
                          ) : null}
                        </td>
                        <td className="fac-tabular">{formatPaiseInr(c.cost_paise)}</td>
                        <td>
                          <FacBadge tone={statusTone(c.status)}>{c.status}</FacBadge>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="fac-btn fac-btn-secondary fac-btn-sm"
                            disabled={submitting}
                            onClick={() => void handleEndContract(c)}
                          >
                            {c.status === "active" ? "End" : "Reactivate"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Register AMC / Service Contract</h2>
                <p className="fac-card-desc">Link an approved M17 vendor to an asset or campus location.</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleCreateContract(e)} className="fac-form-grid">
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-kind">
                  Contract Type
                </label>
                <select
                  id="con-kind"
                  className="fac-select"
                  value={conKind}
                  onChange={(e) => setConKind(e.target.value as ServiceContract["kind"])}
                >
                  <option value="amc">AMC</option>
                  <option value="warranty">Warranty</option>
                  <option value="service">Service</option>
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-title">
                  Title *
                </label>
                <input
                  id="con-title"
                  className="fac-input"
                  required
                  placeholder="HVAC Annual Maintenance Contract"
                  value={conTitle}
                  onChange={(e) => setConTitle(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-vendor">
                  M17 Vendor UUID *
                </label>
                <input
                  id="con-vendor"
                  className="fac-input"
                  required
                  placeholder="Approved vendor UUID"
                  value={conVendorId}
                  onChange={(e) => setConVendorId(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-cost">
                  Contract Value (₹)
                </label>
                <input
                  id="con-cost"
                  type="number"
                  min={0}
                  step="0.01"
                  className="fac-input"
                  placeholder="125000"
                  value={conCostRs}
                  onChange={(e) => setConCostRs(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-start">
                  Starts On *
                </label>
                <input
                  id="con-start"
                  type="date"
                  className="fac-input"
                  required
                  value={conStartsOn}
                  onChange={(e) => setConStartsOn(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-end">
                  Ends On *
                </label>
                <input
                  id="con-end"
                  type="date"
                  className="fac-input"
                  required
                  value={conEndsOn}
                  onChange={(e) => setConEndsOn(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-asset">
                  Asset UUID (optional)
                </label>
                <input
                  id="con-asset"
                  className="fac-input"
                  placeholder="M17 asset UUID"
                  value={conAssetId}
                  onChange={(e) => setConAssetId(e.target.value)}
                />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="con-loc">
                  Location UUID (optional)
                </label>
                <input
                  id="con-loc"
                  className="fac-input"
                  placeholder="Facility location UUID"
                  value={conLocationId}
                  onChange={(e) => setConLocationId(e.target.value)}
                />
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="con-doc">
                  M25 Document Reference (optional)
                </label>
                <input
                  id="con-doc"
                  className="fac-input"
                  placeholder="Signed contract document ref"
                  value={conDocRef}
                  onChange={(e) => setConDocRef(e.target.value)}
                />
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Save Contract
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
