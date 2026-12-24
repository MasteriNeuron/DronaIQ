"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatLabel,
  formatShortId,
  itApi,
  type ItCapabilities,
  type ItContract,
  type ItExpiringSummary,
  type ItVendorPerformance,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, KpiCard, PageHero, StatusPill } from "../_components/ItAssetsUI";

export default function WarrantyAmcPage() {
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [contracts, setContracts] = useState<ItContract[]>([]);
  const [expiring, setExpiring] = useState<ItExpiringSummary | null>(null);
  const [days, setDays] = useState(60);
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Contract form
  const [campusId, setCampusId] = useState("");
  const [kind, setKind] = useState<"extended_warranty" | "amc" | "support">("amc");
  const [assetId, setAssetId] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [providerName, setProviderName] = useState("");
  const [reference, setReference] = useState("");
  const [coverage, setCoverage] = useState("");
  const [contactRef, setContactRef] = useState("");
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [remindDays, setRemindDays] = useState("30");

  // Vendor performance lookup & review
  const [lookupVendorId, setLookupVendorId] = useState("");
  const [vendorPerf, setVendorPerf] = useState<ItVendorPerformance | null>(null);
  const [reviewRating, setReviewRating] = useState("5");
  const [reviewNote, setReviewNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [duties, ex] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.expiring(days).catch(() => null),
      ]);
      const derived = deriveItCapabilities(duties);
      setCaps(derived);
      setExpiring(ex);

      if (derived.canViewContracts) {
        const list = await itApi.contracts({ status: statusFilter || undefined }).catch(() => []);
        setContracts(list);
      } else {
        setContracts([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load warranty & AMC records.");
    } finally {
      setLoading(false);
    }
  }, [days, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleSaveContract(e: React.FormEvent) {
    e.preventDefault();
    if (!vendorId.trim() && !providerName.trim()) {
      setError("Provide either an M17 Vendor UUID or a Provider Name.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.saveContract({
        campus_id: campusId.trim(),
        kind,
        asset_id: assetId.trim() || undefined,
        vendor_id: vendorId.trim() || undefined,
        provider_name: providerName.trim() || undefined,
        reference: reference.trim() || undefined,
        coverage: coverage.trim() || undefined,
        contact_ref: contactRef.trim() || undefined,
        starts_on: startsOn,
        ends_on: endsOn,
        remind_days: Number(remindDays) || 30,
      });
      setNotice("Warranty / AMC contract saved. Renewal reminders are queued by the daily M36 sweep.");
      setReference("");
      setCoverage("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save contract.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLookupVendor(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupVendorId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const perf = await itApi.vendorPerformance(lookupVendorId.trim());
      setVendorPerf(perf);
    } catch (err) {
      setVendorPerf(null);
      setError(err instanceof Error ? err.message : "Vendor performance lookup failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReviewVendor(e: React.FormEvent) {
    e.preventDefault();
    if (!lookupVendorId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.reviewVendor(lookupVendorId.trim(), {
        rating: Number(reviewRating),
        note: reviewNote.trim() || undefined,
      });
      setNotice("Append-only vendor review recorded.");
      setReviewNote("");
      const perf = await itApi.vendorPerformance(lookupVendorId.trim());
      setVendorPerf(perf);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit vendor review.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="itm-stack">
      <PageHero
        title="Warranty, AMC & Vendor Performance"
        subtitle="Track extended warranties, annual maintenance contracts (AMCs), renewal reminders, and M17 vendor repair turnaround."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="itm-kpi-grid">
        <KpiCard label="Active Contracts" value={contracts.filter((c) => c.status === "active").length} note={`Total listed: ${contracts.length}`} />
        <KpiCard label={`Warranties Expiring (${days}d)`} value={expiring?.warranties.length ?? 0} accent={(expiring?.warranties.length ?? 0) > 0 ? "danger" : "default"} />
        <KpiCard label={`Contracts Expiring (${days}d)`} value={expiring?.contracts.length ?? 0} accent={(expiring?.contracts.length ?? 0) > 0 ? "gold" : "default"} />
        <KpiCard label={`Licences Expiring (${days}d)`} value={expiring?.licences.length ?? 0} />
      </div>

      {caps.canManageContracts ? (
        <GlassCard title="Register Warranty / AMC / Support Contract">
          <form onSubmit={handleSaveContract} className="itm-form-grid">
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-campus">Campus UUID *</label>
              <input id="ct-campus" className="itm-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} required />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-kind">Contract Kind *</label>
              <select id="ct-kind" className="itm-select" value={kind} onChange={(e) => setKind(e.target.value as "extended_warranty" | "amc" | "support")}>
                <option value="amc">Annual Maintenance Contract (AMC)</option>
                <option value="extended_warranty">Extended Warranty</option>
                <option value="support">Support Agreement</option>
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-vendor">M17 Vendor UUID (or Provider below)</label>
              <input id="ct-vendor" className="itm-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)} />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-prov">Provider Name</label>
              <input id="ct-prov" className="itm-input" value={providerName} onChange={(e) => setProviderName(e.target.value)} placeholder="e.g., CareTech AMC Services" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-asset">Specific Asset UUID (Optional)</label>
              <input id="ct-asset" className="itm-input" value={assetId} onChange={(e) => setAssetId(e.target.value)} />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-ref">Contract Reference</label>
              <input id="ct-ref" className="itm-input" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g., AMC-2026-01" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-start">Starts On *</label>
              <input id="ct-start" type="date" className="itm-input" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-end">Ends On *</label>
              <input id="ct-end" type="date" className="itm-input" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} required />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-rem">Remind Lead Days (1–365)</label>
              <input id="ct-rem" type="number" min="1" max="365" className="itm-input itm-tabular" value={remindDays} onChange={(e) => setRemindDays(e.target.value)} />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-contact">Support Contact Ref</label>
              <input id="ct-contact" className="itm-input" value={contactRef} onChange={(e) => setContactRef(e.target.value)} placeholder="Service desk reference" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="ct-cov">Coverage Summary</label>
              <input id="ct-cov" className="itm-input" value={coverage} onChange={(e) => setCoverage(e.target.value)} placeholder="On-site hardware replacement" />
            </div>
            <div className="itm-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                Save Contract
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <div className="itm-two-col">
        <GlassCard
          title="Expiring Horizon"
          actions={
            <select className="itm-select" style={{ width: 145 }} value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value={30}>Next 30 Days</option>
              <option value={60}>Next 60 Days</option>
              <option value={90}>Next 90 Days</option>
              <option value={180}>Next 180 Days</option>
              <option value={365}>Next 365 Days</option>
            </select>
          }
        >
          {!expiring || expiring.warranties.length + expiring.contracts.length + expiring.licences.length === 0 ? (
            <EmptyState message={`No warranties, contracts, or licences expiring within ${days} days.`} />
          ) : (
            <div className="itm-stack" style={{ gap: "0.65rem" }}>
              {expiring.warranties.map((w) => (
                <div key={w.asset_id} className="itm-kv-item" style={{ display: "flex", justifyContent: "space-between" }}>
                  <div>
                    <StatusPill status="expiring" />{" "}
                    <Link href={`/admin/it-assets/directory/${w.asset_id}`} style={{ fontWeight: 600, color: "var(--itm-navy)", marginLeft: "0.35rem" }}>
                      Device Warranty · {w.asset_tag}
                    </Link>
                  </div>
                  <span className="itm-tabular itm-muted">{w.expires_on}</span>
                </div>
              ))}
              {expiring.contracts.map((c) => (
                <div key={c.id} className="itm-kv-item" style={{ display: "flex", justifyContent: "space-between" }}>
                  <div>
                    <StatusPill status="expiring" />{" "}
                    <span style={{ fontWeight: 600, marginLeft: "0.35rem" }}>{formatLabel(c.kind)} ({formatShortId(c.id)})</span>
                  </div>
                  <span className="itm-tabular itm-muted">{c.ends_on}</span>
                </div>
              ))}
              {expiring.licences.map((l) => (
                <div key={l.id} className="itm-kv-item" style={{ display: "flex", justifyContent: "space-between" }}>
                  <div>
                    <StatusPill status="expiring" />{" "}
                    <span style={{ fontWeight: 600, marginLeft: "0.35rem" }}>Software Licence ({formatShortId(l.id)})</span>
                  </div>
                  <span className="itm-tabular itm-muted">{l.valid_to}</span>
                </div>
              ))}
            </div>
          )}
        </GlassCard>

        <GlassCard title="M17 Vendor Performance & Reviews">
          <form onSubmit={handleLookupVendor} className="itm-actions" style={{ marginBottom: "0.9rem" }}>
            <input className="itm-input" value={lookupVendorId} onChange={(e) => setLookupVendorId(e.target.value)} required placeholder="Enter M17 Vendor UUID..." />
            <button type="submit" className="itm-btn itm-btn-gold" disabled={busy}>
              Inspect Vendor
            </button>
          </form>
          {vendorPerf ? (
            <div className="itm-stack">
              <div className="itm-kv-grid">
                <div className="itm-kv-item">
                  <div className="itm-kv-label">Average Rating</div>
                  <div className="itm-kv-val itm-tabular">{vendorPerf.average_rating ?? "—"} / 5</div>
                </div>
                <div className="itm-kv-item">
                  <div className="itm-kv-label">Reviews</div>
                  <div className="itm-kv-val itm-tabular">{vendorPerf.reviews}</div>
                </div>
                <div className="itm-kv-item">
                  <div className="itm-kv-label">Repairs</div>
                  <div className="itm-kv-val itm-tabular">{vendorPerf.repairs}</div>
                </div>
                <div className="itm-kv-item">
                  <div className="itm-kv-label">Median Repair Hours</div>
                  <div className="itm-kv-val itm-tabular">{vendorPerf.median_repair_hours ?? "—"}</div>
                </div>
              </div>
              {caps.canManageContracts ? (
                <form onSubmit={handleReviewVendor} className="itm-form-grid">
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="vr-r">Rating (1–5)</label>
                    <input id="vr-r" type="number" min="1" max="5" className="itm-input" value={reviewRating} onChange={(e) => setReviewRating(e.target.value)} required />
                  </div>
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="vr-n">Review Note</label>
                    <input id="vr-n" className="itm-input" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Turnaround & quality note" />
                  </div>
                  <div className="itm-field" style={{ justifyContent: "flex-end" }}>
                    <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                      Add Review
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          ) : (
            <EmptyState message="Enter an M17 vendor UUID to view M36 repair turnaround and review ratings." />
          )}
        </GlassCard>
      </div>

      <GlassCard
        title="Contracts & AMC Register"
        actions={
          <select className="itm-select" style={{ width: 165 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="cancelled">Cancelled</option>
          </select>
        }
      >
        {loading ? (
          <EmptyState message="Loading contracts..." />
        ) : contracts.length === 0 ? (
          <EmptyState message="No warranty or AMC contracts recorded in your scope." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Kind & Reference</th>
                  <th>Provider / M17 Vendor</th>
                  <th>Validity</th>
                  <th>Coverage</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{formatLabel(c.kind)}</div>
                      <div className="itm-muted" style={{ fontSize: "0.78rem" }}>{c.reference ?? formatShortId(c.id)}</div>
                    </td>
                    <td>{c.provider_name ?? formatShortId(c.vendor_id)}</td>
                    <td className="itm-tabular">
                      {c.starts_on} → {c.ends_on}
                    </td>
                    <td>{c.coverage ?? "—"}</td>
                    <td><StatusPill status={c.status} /></td>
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
