"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert } from "lucide-react";
import {
  FACILITY_CATEGORIES,
  facilitiesApi,
  generateIdempotencyKey,
  isUuid,
  type AvailabilityItem,
  type FacilityCategory,
  type FacilityLocation,
  type WorkOrder,
} from "../_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  formatFacDateTime,
  statusTone,
} from "../_components/FacilitiesUI";

export default function EmergenciesConsole() {
  const [emergencies, setEmergencies] = useState<WorkOrder[]>([]);
  const [availability, setAvailability] = useState<AvailabilityItem[]>([]);
  const [availWindow, setAvailWindow] = useState<{ from: string; to: string } | null>(null);
  const [locations, setLocations] = useState<FacilityLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Declare emergency form
  const [emTitle, setEmTitle] = useState("");
  const [emCategory, setEmCategory] = useState<FacilityCategory>("safety");
  const [emLocationId, setEmLocationId] = useState("");
  const [emAssetId, setEmAssetId] = useState("");
  const [emDescription, setEmDescription] = useState("");
  const [emInjury, setEmInjury] = useState(false);
  const [emMarkUnsafe, setEmMarkUnsafe] = useState(true);

  // Principal emergency review
  const [reviewWoId, setReviewWoId] = useState("");
  const [reviewNote, setReviewNote] = useState("");

  // Downtime open / close
  const [dtLocationId, setDtLocationId] = useState("");
  const [dtAssetId, setDtAssetId] = useState("");
  const [dtImpact, setDtImpact] = useState<"unavailable" | "degraded">("unavailable");
  const [dtReason, setDtReason] = useState("");
  const [closeDowntimeId, setCloseDowntimeId] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [woRes, avRes, locRes] = await Promise.all([
        facilitiesApi.workOrders.list({ kind: "emergency", limit: 50 }),
        facilitiesApi.downtime.availability(),
        facilitiesApi.locations.list({ limit: 100 }).catch(() => ({ items: [] as FacilityLocation[] })),
      ]);
      setEmergencies(woRes.items ?? []);
      setAvailability(avRes.items ?? []);
      setAvailWindow({ from: avRes.from, to: avRes.to });
      setLocations(locRes.items ?? []);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [woRes, avRes, locRes] = await Promise.all([
          facilitiesApi.workOrders.list({ kind: "emergency", limit: 50 }),
          facilitiesApi.downtime.availability(),
          facilitiesApi.locations.list({ limit: 100 }).catch(() => ({ items: [] as FacilityLocation[] })),
        ]);
        if (!active) return;
        setEmergencies(woRes.items ?? []);
        setAvailability(avRes.items ?? []);
        setAvailWindow({ from: avRes.from, to: avRes.to });
        setLocations(locRes.items ?? []);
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
  }, []);

  const handleDeclareEmergency = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        idempotency_key: generateIdempotencyKey("emg"),
        category: emCategory,
        title: emTitle.trim(),
        injury: emInjury,
        mark_unsafe: emMarkUnsafe,
      };
      if (emLocationId.trim() && isUuid(emLocationId)) body.location_id = emLocationId.trim();
      if (emAssetId.trim() && isUuid(emAssetId)) body.asset_id = emAssetId.trim();
      if (emDescription.trim()) body.description = emDescription.trim();

      const created = await facilitiesApi.emergencies.declare(body);
      setNotice(
        `Emergency ${created.wo_no} declared${created.notified !== undefined ? ` (${created.notified} stakeholders notified)` : ""}.`,
      );
      setEmTitle("");
      setEmDescription("");
      setEmAssetId("");
      setEmInjury(false);
      await loadData();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewEmergency = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewWoId.trim() || !reviewNote.trim()) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.workOrders.reviewEmergency(reviewWoId.trim(), reviewNote.trim());
      setNotice("Principal emergency review recorded. Work order is now eligible for closure.");
      setReviewWoId("");
      setReviewNote("");
      await loadData();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenDowntime = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: { location_id?: string; asset_id?: string; impact: "unavailable" | "degraded"; reason: string } = {
        impact: dtImpact,
        reason: dtReason.trim(),
      };
      if (dtLocationId.trim() && isUuid(dtLocationId)) body.location_id = dtLocationId.trim();
      if (dtAssetId.trim() && isUuid(dtAssetId)) body.asset_id = dtAssetId.trim();

      const res = await facilitiesApi.downtime.open(body);
      setNotice(`Downtime window opened (ref ${res.id}).`);
      setDtReason("");
      setDtAssetId("");
      await loadData();
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCloseDowntime = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isUuid(closeDowntimeId)) {
      setError(new Error("Enter a valid Downtime UUID to close an active outage window."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await facilitiesApi.downtime.close(closeDowntimeId.trim());
      setNotice("Downtime window closed and facility restored to service.");
      setCloseDowntimeId("");
      await loadData();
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
              <ShieldAlert size={13} aria-hidden />
              Emergency Response &amp; Availability
            </span>
            <h1 className="fac-hero-title fac-display">Emergencies &amp; Downtime Management</h1>
            <p className="fac-hero-subtitle">
              Declare urgent campus hazards with optional M22 medical coordination, record mandatory principal
              post-emergency reviews, and track location/asset downtime availability.
            </p>
          </div>
          <div className="fac-hero-actions">
            <button type="button" className="fac-btn fac-btn-ghost" onClick={() => void loadData()}>
              <RefreshCw size={15} aria-hidden />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {notice ? <FacBanner tone="success">{notice}</FacBanner> : null}
      <FacErrorNotice error={error} onRetry={() => void loadData()} />

      <div className="fac-grid-2">
        <section className="fac-card" style={{ borderColor: "rgba(190, 18, 60, 0.25)" }}>
          <div className="fac-card-header">
            <div>
              <h2 className="fac-card-title fac-display" style={{ color: "var(--fac-coral)" }}>
                <ShieldAlert size={17} aria-hidden />
                Declare Facility Emergency
              </h2>
              <p className="fac-card-desc">
                Creates an immediately approved urgent work order, optionally marks the space unsafe, and dispatches alerts.
              </p>
            </div>
          </div>
          <form onSubmit={(e) => void handleDeclareEmergency(e)} className="fac-form-grid">
            <div className="fac-field fac-field-full">
              <label className="fac-label" htmlFor="em-title">
                Emergency Summary *
              </label>
              <input
                id="em-title"
                className="fac-input"
                required
                placeholder="Gas smell in Chemistry Lab 1"
                value={emTitle}
                onChange={(e) => setEmTitle(e.target.value)}
              />
            </div>
            <div className="fac-field">
              <label className="fac-label" htmlFor="em-cat">
                Category
              </label>
              <select id="em-cat" className="fac-select" value={emCategory} onChange={(e) => setEmCategory(e.target.value as FacilityCategory)}>
                {FACILITY_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c.replace(/_/g, " ")}
                  </option>
                ))}
              </select>
            </div>
            <div className="fac-field">
              <label className="fac-label" htmlFor="em-loc">
                Affected Location
              </label>
              <select id="em-loc" className="fac-select" value={emLocationId} onChange={(e) => setEmLocationId(e.target.value)}>
                <option value="">Select location</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.code} — {l.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="fac-field fac-field-full">
              <label className="fac-label" htmlFor="em-asset">
                Affected M17 Asset UUID (optional)
              </label>
              <input id="em-asset" className="fac-input" placeholder="Asset UUID" value={emAssetId} onChange={(e) => setEmAssetId(e.target.value)} />
            </div>
            <div className="fac-field fac-field-full">
              <label className="fac-label" htmlFor="em-desc">
                Immediate Situation &amp; Containment Details
              </label>
              <textarea id="em-desc" className="fac-textarea" placeholder="Evacuation status, power/valve isolation, responder needed…" value={emDescription} onChange={(e) => setEmDescription(e.target.value)} />
            </div>
            <div className="fac-field fac-field-full" style={{ display: "flex", flexWrap: "wrap", gap: "1rem" }}>
              <label className="fac-checkbox-row">
                <input type="checkbox" checked={emMarkUnsafe} onChange={(e) => setEmMarkUnsafe(e.target.checked)} />
                Mark space unsafe &amp; open downtime
              </label>
              <label className="fac-checkbox-row">
                <input type="checkbox" checked={emInjury} onChange={(e) => setEmInjury(e.target.checked)} />
                Injury reported (triggers M22 medical alert)
              </label>
            </div>
            <div className="fac-field fac-field-full">
              <button type="submit" className="fac-btn fac-btn-danger" disabled={submitting}>
                <ShieldAlert size={15} aria-hidden />
                Declare Emergency Now
              </button>
            </div>
          </form>
        </section>

        <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Principal Emergency Review</h2>
                <p className="fac-card-desc">
                  Must be signed off by a Principal/Admin other than the person who declared the emergency.
                </p>
              </div>
            </div>
            <form onSubmit={(e) => void handleReviewEmergency(e)} className="fac-form-grid">
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="rev-wo">
                  Emergency Work Order *
                </label>
                <select id="rev-wo" className="fac-select" required value={reviewWoId} onChange={(e) => setReviewWoId(e.target.value)}>
                  <option value="">Select emergency WO…</option>
                  {emergencies
                    .filter((wo) => !wo.emergency_reviewed_at)
                    .map((wo) => (
                      <option key={wo.id} value={wo.id}>
                        {wo.wo_no} — {wo.title} ({wo.status})
                      </option>
                    ))}
                </select>
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="rev-note">
                  Post-Incident Review Note *
                </label>
                <textarea
                  id="rev-note"
                  className="fac-textarea"
                  required
                  placeholder="Root cause verified, safety clearance confirmed…"
                  value={reviewNote}
                  onChange={(e) => setReviewNote(e.target.value)}
                />
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  <CheckCircle2 size={15} aria-hidden />
                  Record Principal Review
                </button>
              </div>
            </form>
          </section>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Manual Downtime Control</h2>
                <p className="fac-card-desc">Open or close planned/unplanned outage windows for a room or asset.</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleOpenDowntime(e)} className="fac-form-grid">
              <div className="fac-field">
                <label className="fac-label" htmlFor="dt-loc">
                  Location
                </label>
                <select id="dt-loc" className="fac-select" value={dtLocationId} onChange={(e) => setDtLocationId(e.target.value)}>
                  <option value="">Select location</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="dt-impact">
                  Impact
                </label>
                <select id="dt-impact" className="fac-select" value={dtImpact} onChange={(e) => setDtImpact(e.target.value as "unavailable" | "degraded")}>
                  <option value="unavailable">Unavailable</option>
                  <option value="degraded">Degraded</option>
                </select>
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="dt-asset">
                  Or M17 Asset UUID
                </label>
                <input id="dt-asset" className="fac-input" placeholder="Optional asset UUID" value={dtAssetId} onChange={(e) => setDtAssetId(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="dt-reason">
                  Reason *
                </label>
                <input id="dt-reason" className="fac-input" required placeholder="Chiller compressor replacement" value={dtReason} onChange={(e) => setDtReason(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-secondary" disabled={submitting}>
                  <AlertTriangle size={14} aria-hidden />
                  Open Downtime Window
                </button>
              </div>
            </form>

            <form onSubmit={(e) => void handleCloseDowntime(e)} style={{ display: "flex", gap: "0.5rem", borderTop: "1px solid rgba(16,36,61,0.08)", paddingTop: "0.85rem" }}>
              <input
                className="fac-input"
                placeholder="Active Downtime UUID to close…"
                value={closeDowntimeId}
                onChange={(e) => setCloseDowntimeId(e.target.value)}
              />
              <button type="submit" className="fac-btn fac-btn-primary fac-btn-sm" disabled={submitting}>
                Close Downtime
              </button>
            </form>
          </section>
        </div>
      </div>

      <div className="fac-grid-2">
        <section className="fac-card">
          <div className="fac-card-header">
            <div>
              <h2 className="fac-card-title fac-display">Emergency Work Orders</h2>
              <p className="fac-card-desc">Track active and reviewed emergency incidents.</p>
            </div>
          </div>
          {loading ? (
            <div className="fac-skeleton" style={{ height: 150 }} />
          ) : emergencies.length === 0 ? (
            <FacEmptyState title="No emergency work orders" description="No facility emergencies have been declared in this scope." />
          ) : (
            <div className="fac-table-wrap">
              <table className="fac-table">
                <thead>
                  <tr>
                    <th>WO #</th>
                    <th>Title</th>
                    <th>Status</th>
                    <th>Principal Review</th>
                  </tr>
                </thead>
                <tbody>
                  {emergencies.map((wo) => (
                    <tr key={wo.id}>
                      <td className="fac-tabular" style={{ fontWeight: 700, color: "var(--fac-navy)" }}>
                        {wo.wo_no}
                      </td>
                      <td>{wo.title}</td>
                      <td>
                        <FacBadge tone={statusTone(wo.status)}>{wo.status.replace(/_/g, " ")}</FacBadge>
                      </td>
                      <td>
                        {wo.emergency_reviewed_at ? (
                          <FacBadge tone="teal">Reviewed {formatFacDateTime(wo.emergency_reviewed_at)}</FacBadge>
                        ) : (
                          <FacBadge tone="coral">Pending review</FacBadge>
                        )}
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
              <h2 className="fac-card-title fac-display">
                <Activity size={16} aria-hidden />
                Availability Report
              </h2>
              <p className="fac-card-desc">
                {availWindow ? `Window: ${availWindow.from} to ${availWindow.to}` : "Location & asset uptime percentages."}
              </p>
            </div>
          </div>
          {availability.length === 0 ? (
            <FacEmptyState title="100% uptime recorded" description="No downtime incidents recorded during the active reporting window." />
          ) : (
            <div className="fac-table-wrap">
              <table className="fac-table">
                <thead>
                  <tr>
                    <th>Location / Asset</th>
                    <th>Incidents</th>
                    <th>Down Hours</th>
                    <th>Availability</th>
                  </tr>
                </thead>
                <tbody>
                  {availability.map((row, idx) => (
                    <tr key={`${row.location_id ?? row.asset_id ?? idx}`}>
                      <td style={{ fontWeight: 600 }}>{row.name || row.location_id || row.asset_id}</td>
                      <td className="fac-tabular">{row.incidents}</td>
                      <td className="fac-tabular">{row.down_hours.toFixed(1)}h</td>
                      <td className="fac-tabular">
                        <FacBadge tone={row.availability_pct >= 99 ? "teal" : row.availability_pct >= 95 ? "amber" : "coral"}>
                          {row.availability_pct.toFixed(2)}%
                        </FacBadge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </>
  );
}
