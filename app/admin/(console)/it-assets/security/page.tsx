"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  itApi,
  type ItCapabilities,
  type ItIncident,
  type ItPostureResponse,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  IntegrationBoundaryNote,
  PageHero,
  StatusPill,
} from "../_components/ItAssetsUI";

export default function DeviceSecurityCompliancePage() {
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [assetId, setAssetId] = useState("");
  const [posture, setPosture] = useState<ItPostureResponse | null>(null);
  const [incidents, setIncidents] = useState<ItIncident[]>([]);
  const [incFilter, setIncFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Manual posture editor
  const [encryption, setEncryption] = useState("unknown");
  const [osName, setOsName] = useState("");
  const [osVersion, setOsVersion] = useState("");
  const [patchStatus, setPatchStatus] = useState("unknown");
  const [endpointProtection, setEndpointProtection] = useState("unknown");
  const [compliance, setCompliance] = useState("unknown");
  const [riskClass, setRiskClass] = useState("unclassified");

  // Incident reporter
  const [incAssetId, setIncAssetId] = useState("");
  const [incKind, setIncKind] = useState<"lost" | "stolen" | "compromised" | "other">("lost");
  const [incRef, setIncRef] = useState("");
  const [incNote, setIncNote] = useState("");

  // Incident resolution
  const [resId, setResId] = useState<string | null>(null);
  const [resStatus, setResStatus] = useState<"confirmed" | "recovered" | "closed">("recovered");
  const [resNote, setResNote] = useState("");
  const [liftRestriction, setLiftRestriction] = useState(false);

  // Maker-checker revocation request & decision
  const [revAssetId, setRevAssetId] = useState("");
  const [revReason, setRevReason] = useState("");
  const [decRevId, setDecRevId] = useState("");
  const [decActioned, setDecActioned] = useState(true);
  const [decNote, setDecNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [duties, list] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.incidents(incFilter || undefined).catch(() => []),
      ]);
      setCaps(deriveItCapabilities(duties));
      setIncidents(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load security incidents.");
    } finally {
      setLoading(false);
    }
  }, [incFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const sp = new URLSearchParams(window.location.search);
      const qAsset = sp.get("asset_id");
      if (qAsset) {
        setAssetId(qAsset);
        void itApi
          .posture(qAsset)
          .then((p) => setPosture(p))
          .catch(() => setPosture(null));
      }
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleInspectPosture(e: React.FormEvent) {
    e.preventDefault();
    if (!assetId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const p = await itApi.posture(assetId.trim());
      setPosture(p);
      if (p.manual) {
        setEncryption(p.manual.encryption);
        setOsName(p.manual.os_name ?? "");
        setOsVersion(p.manual.os_version ?? "");
        setPatchStatus(p.manual.patch_status);
        setEndpointProtection(p.manual.endpoint_protection);
        setCompliance(p.manual.compliance);
        setRiskClass(p.manual.risk_class);
      }
    } catch (err) {
      setPosture(null);
      setError(err instanceof Error ? err.message : "Could not load device posture.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveManualPosture(e: React.FormEvent) {
    e.preventDefault();
    if (!assetId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.setPosture(assetId.trim(), {
        encryption,
        os_name: osName.trim() || undefined,
        os_version: osVersion.trim() || undefined,
        patch_status: patchStatus,
        endpoint_protection: endpointProtection,
        compliance,
        risk_class: riskClass,
        last_checkin: new Date().toISOString(),
      });
      setNotice("Manual security posture recorded (always labelled Manually Recorded — Unverified).");
      const refreshed = await itApi.posture(assetId.trim());
      setPosture(refreshed);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save manual posture.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReportIncident(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.reportIncident(incAssetId.trim(), {
        kind: incKind,
        security_ref: incRef.trim() || undefined,
        note: incNote.trim() || undefined,
      });
      setNotice("Incident recorded. Lost, stolen, or compromised devices are automatically restricted.");
      setIncRef("");
      setIncNote("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to report incident.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveIncident(e: React.FormEvent) {
    e.preventDefault();
    if (!resId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.resolveIncident(resId, {
        status: resStatus,
        note: resNote.trim() || undefined,
        lift_restriction: liftRestriction,
      });
      setNotice("Incident updated.");
      setResId(null);
      setResNote("");
      setLiftRestriction(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update incident.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="itm-stack">
      <PageHero
        title="Device Security & Compliance"
        subtitle="Inspect side-by-side manual versus provider-reported security posture, manage lost/stolen/compromised restrictions, and track maker-checker revocation requests."
      />

      <IntegrationBoundaryNote message="M30 Integration Boundary: M30 currently has no MDM or endpoint-management provider integration. Manually entered posture is always labelled 'Manually Recorded — Unverified' and never marks a device as verified secure. No student browsing or activity data is ever collected." />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Inspect Device Posture (Manual vs Provider — Never Merged)">
        <form onSubmit={handleInspectPosture} className="itm-actions" style={{ marginBottom: "1rem" }}>
          <input className="itm-input" value={assetId} onChange={(e) => setAssetId(e.target.value)} required placeholder="Enter Asset UUID to inspect posture..." />
          <button type="submit" className="itm-btn itm-btn-gold" disabled={busy}>
            Load Posture
          </button>
        </form>

        {posture ? (
          <div className="itm-stack">
            <div className="itm-actions">
              <span className="itm-label">Overall Provider Verification:</span>
              {posture.verified_secure ? (
                <span className="itm-pill itm-pill-success">Provider-Verified Secure</span>
              ) : (
                <span className="itm-pill itm-pill-warn">Not Provider-Verified</span>
              )}
              <span className="itm-muted" style={{ fontSize: "0.8rem" }}>{posture.note}</span>
            </div>

            <div className="itm-two-col">
              <div className="itm-posture-box itm-posture-manual">
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.7rem" }}>
                  <strong>Manual Record (Typed by Staff — Unverified)</strong>
                  <StatusPill status="manual_unverified" />
                </div>
                {posture.manual ? (
                  <div className="itm-kv-grid">
                    <div className="itm-kv-item"><div className="itm-kv-label">Encryption</div><div className="itm-kv-val">{formatLabel(posture.manual.encryption)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">OS</div><div className="itm-kv-val">{posture.manual.os_name ?? "—"} {posture.manual.os_version ?? ""}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Patch Status</div><div className="itm-kv-val">{formatLabel(posture.manual.patch_status)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Endpoint Protection</div><div className="itm-kv-val">{formatLabel(posture.manual.endpoint_protection)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Compliance</div><div className="itm-kv-val">{formatLabel(posture.manual.compliance)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Last Check-In</div><div className="itm-kv-val itm-tabular">{formatDateTime(posture.manual.last_checkin)}</div></div>
                  </div>
                ) : (
                  <EmptyState message="No manual posture recorded for this device." />
                )}
              </div>

              <div className="itm-posture-box itm-posture-provider">
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "0.7rem" }}>
                  <strong>Provider Record (M30 Endpoint Feed)</strong>
                  {posture.provider ? <StatusPill status="provider_reported" /> : <span className="itm-pill itm-pill-neutral">No Provider Data</span>}
                </div>
                {posture.provider ? (
                  <div className="itm-kv-grid">
                    <div className="itm-kv-item"><div className="itm-kv-label">Encryption</div><div className="itm-kv-val">{formatLabel(posture.provider.encryption)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">OS</div><div className="itm-kv-val">{posture.provider.os_name ?? "—"} {posture.provider.os_version ?? ""}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Patch Status</div><div className="itm-kv-val">{formatLabel(posture.provider.patch_status)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Endpoint Protection</div><div className="itm-kv-val">{formatLabel(posture.provider.endpoint_protection)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Compliance</div><div className="itm-kv-val">{formatLabel(posture.provider.compliance)}</div></div>
                    <div className="itm-kv-item"><div className="itm-kv-label">Last Check-In</div><div className="itm-kv-val itm-tabular">{formatDateTime(posture.provider.last_checkin)}</div></div>
                  </div>
                ) : (
                  <EmptyState message="No provider data. M30 does not yet have an active MDM / endpoint integration feed." />
                )}
              </div>
            </div>
          </div>
        ) : null}

        {caps.canEditPosture && assetId.trim() ? (
          <form onSubmit={handleSaveManualPosture} className="itm-form-grid" style={{ marginTop: "1rem", paddingTop: "1rem", borderTop: "1px solid var(--itm-border)" }}>
            <div className="itm-field">
              <label className="itm-label" htmlFor="mp-enc">Encryption (Manual)</label>
              <select id="mp-enc" className="itm-select" value={encryption} onChange={(e) => setEncryption(e.target.value)}>
                <option value="unknown">Unknown</option>
                <option value="enabled">Enabled</option>
                <option value="disabled">Disabled</option>
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="mp-os">OS Name</label>
              <input id="mp-os" className="itm-input" value={osName} onChange={(e) => setOsName(e.target.value)} placeholder="e.g., Windows / ChromeOS" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="mp-osv">OS Version</label>
              <input id="mp-osv" className="itm-input" value={osVersion} onChange={(e) => setOsVersion(e.target.value)} placeholder="e.g., 11 23H2" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="mp-patch">Patch Status</label>
              <select id="mp-patch" className="itm-select" value={patchStatus} onChange={(e) => setPatchStatus(e.target.value)}>
                <option value="unknown">Unknown</option>
                <option value="current">Current</option>
                <option value="behind">Behind</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="mp-ep">Endpoint Protection</label>
              <select id="mp-ep" className="itm-select" value={endpointProtection} onChange={(e) => setEndpointProtection(e.target.value)}>
                <option value="unknown">Unknown</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="absent">Absent</option>
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="mp-comp">Self-Recorded Compliance</label>
              <select id="mp-comp" className="itm-select" value={compliance} onChange={(e) => setCompliance(e.target.value)}>
                <option value="unknown">Unknown</option>
                <option value="compliant">Compliant</option>
                <option value="non_compliant">Non-Compliant</option>
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="mp-risk">Risk Class</label>
              <select id="mp-risk" className="itm-select" value={riskClass} onChange={(e) => setRiskClass(e.target.value)}>
                <option value="unclassified">Unclassified</option>
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div className="itm-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                Save Manual Posture
              </button>
            </div>
          </form>
        ) : null}
      </GlassCard>

      <div className="itm-two-col">
        <GlassCard title="Report Lost / Stolen / Compromised Device">
          <form onSubmit={handleReportIncident} className="itm-stack">
            <div className="itm-form-grid">
              <div className="itm-field">
                <label className="itm-label" htmlFor="inc-asset">Asset UUID *</label>
                <input id="inc-asset" className="itm-input" value={incAssetId} onChange={(e) => setIncAssetId(e.target.value)} required />
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="inc-kind">Incident Kind *</label>
                <select id="inc-kind" className="itm-select" value={incKind} onChange={(e) => setIncKind(e.target.value as "lost" | "stolen" | "compromised" | "other")}>
                  <option value="lost">Lost (Restricts Device)</option>
                  <option value="stolen">Stolen (Restricts Device)</option>
                  <option value="compromised">Compromised (Restricts Device)</option>
                  <option value="other">Other</option>
                </select>
              </div>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="inc-ref">Security / Police Ref (Optional)</label>
              <input id="inc-ref" className="itm-input" value={incRef} onChange={(e) => setIncRef(e.target.value)} placeholder="e.g., FIR-2231" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="inc-note">Incident Note</label>
              <input id="inc-note" className="itm-input" value={incNote} onChange={(e) => setIncNote(e.target.value)} />
            </div>
            <button type="submit" className="itm-btn itm-btn-danger" disabled={busy}>
              Report Incident & Restrict Device
            </button>
          </form>
        </GlassCard>

        <GlassCard title="Access Revocation Records (Maker-Checker)">
          <div className="itm-stack">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError(null);
                setNotice(null);
                try {
                  const r = await itApi.requestRevocation(revAssetId.trim(), revReason.trim());
                  setNotice(`Revocation request recorded (ID: ${r.id}). A different IT administrator must confirm it was actioned externally.`);
                  setRevReason("");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Revocation request failed.");
                } finally {
                  setBusy(false);
                }
              }}
              className="itm-form-grid"
            >
              <div className="itm-field">
                <label className="itm-label" htmlFor="rv-asset">Asset UUID</label>
                <input id="rv-asset" className="itm-input" value={revAssetId} onChange={(e) => setRevAssetId(e.target.value)} required />
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="rv-reason">Revocation Reason</label>
                <input id="rv-reason" className="itm-input" value={revReason} onChange={(e) => setRevReason(e.target.value)} required placeholder="e.g., Revoke school mail & Wi-Fi cert" />
              </div>
              <div className="itm-field" style={{ justifyContent: "flex-end" }}>
                <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                  Request Revocation
                </button>
              </div>
            </form>

            {caps.canLiftRestrictionOrRevoke ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setError(null);
                  setNotice(null);
                  try {
                    await itApi.decideRevocation(decRevId.trim(), { actioned: decActioned, note: decNote.trim() });
                    setNotice("Revocation decision recorded (confirms manual action in external vendor system).");
                    setDecRevId("");
                    setDecNote("");
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Revocation decision failed.");
                  } finally {
                    setBusy(false);
                  }
                }}
                className="itm-form-grid"
                style={{ paddingTop: "0.75rem", borderTop: "1px solid var(--itm-border)" }}
              >
                <div className="itm-field">
                  <label className="itm-label" htmlFor="dr-id">Revocation UUID</label>
                  <input id="dr-id" className="itm-input" value={decRevId} onChange={(e) => setDecRevId(e.target.value)} required />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="dr-note">Confirmation Note (3+ chars)</label>
                  <input id="dr-note" className="itm-input" value={decNote} onChange={(e) => setDecNote(e.target.value)} required placeholder="Done in Google Workspace / Wi-Fi console" />
                </div>
                <div className="itm-field" style={{ justifyContent: "center" }}>
                  <label style={{ fontSize: "0.82rem", display: "flex", gap: "0.35rem" }}>
                    <input type="checkbox" checked={decActioned} onChange={(e) => setDecActioned(e.target.checked)} />
                    Actioned Externally
                  </label>
                </div>
                <div className="itm-field" style={{ justifyContent: "flex-end" }}>
                  <button type="submit" className="itm-btn itm-btn-gold" disabled={busy}>
                    Record Decision
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        </GlassCard>
      </div>

      {resId ? (
        <GlassCard
          title="Resolve Incident"
          actions={
            <button type="button" className="itm-btn itm-btn-secondary itm-btn-sm" onClick={() => setResId(null)}>
              Cancel
            </button>
          }
        >
          <form onSubmit={handleResolveIncident} className="itm-form-grid">
            <div className="itm-field">
              <label className="itm-label" htmlFor="rs-st">New Status</label>
              <select id="rs-st" className="itm-select" value={resStatus} onChange={(e) => setResStatus(e.target.value as "confirmed" | "recovered" | "closed")}>
                <option value="confirmed">Confirmed</option>
                <option value="recovered">Recovered</option>
                <option value="closed">Closed</option>
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="rs-note">Resolution Note</label>
              <input id="rs-note" className="itm-input" value={resNote} onChange={(e) => setResNote(e.target.value)} />
            </div>
            {caps.canLiftRestrictionOrRevoke ? (
              <div className="itm-field" style={{ justifyContent: "center" }}>
                <label style={{ fontSize: "0.82rem", display: "flex", gap: "0.4rem" }}>
                  <input type="checkbox" checked={liftRestriction} onChange={(e) => setLiftRestriction(e.target.checked)} />
                  Lift device restriction (IT Admin only)
                </label>
              </div>
            ) : null}
            <div className="itm-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                Save Resolution
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title={`Security Incidents (${incidents.length})`}
        actions={
          <select className="itm-select" style={{ width: 165 }} value={incFilter} onChange={(e) => setIncFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="reported">Reported</option>
            <option value="confirmed">Confirmed</option>
            <option value="recovered">Recovered</option>
            <option value="closed">Closed</option>
          </select>
        }
      >
        {loading ? (
          <EmptyState message="Loading security incidents..." />
        ) : incidents.length === 0 ? (
          <EmptyState message="No security incidents recorded in your scope." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Asset</th>
                  <th>Kind</th>
                  <th>Status</th>
                  <th>Reference & Note</th>
                  <th>Reported</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {incidents.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <Link href={`/admin/it-assets/directory/${i.asset_id}`} style={{ fontWeight: 600, color: "var(--itm-navy)", textDecoration: "underline" }}>
                        {formatShortId(i.asset_id)}
                      </Link>
                    </td>
                    <td><StatusPill status={i.kind} /></td>
                    <td><StatusPill status={i.status} /></td>
                    <td>
                      <div>{i.security_ref ?? "—"}</div>
                      {i.note ? <div className="itm-muted" style={{ fontSize: "0.78rem" }}>{i.note}</div> : null}
                    </td>
                    <td className="itm-tabular" style={{ fontSize: "0.8rem" }}>{formatDateTime(i.created_at)}</td>
                    <td>
                      {i.status !== "closed" && caps.canEditPosture ? (
                        <button type="button" className="itm-btn itm-btn-secondary itm-btn-sm" onClick={() => setResId(i.id)}>
                          Resolve
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
