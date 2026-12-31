"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import { useCallback, useEffect, useState } from "react";
import { CampusSelect } from "@/components/admin/CampusSelect";
import { AssetSelect } from "@/components/admin/AssetSelect";
import {
  deriveItCapabilities,
  formatLabel,
  formatShortId,
  itApi,
  type ItCapabilities,
  type ItLicence,
  type ItSoftware,
} from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ItAssetsUI";

export default function SoftwareLicencesPage() {
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [software, setSoftware] = useState<ItSoftware[]>([]);
  const [licences, setLicences] = useState<ItLicence[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add software
  const [swName, setSwName] = useState("");
  const [swPublisher, setSwPublisher] = useState("");
  const [swVersion, setSwVersion] = useState("");
  const [swCategory, setSwCategory] = useState("application");

  // Add licence (NEVER a licence key — only secret-manager reference name)
  const [licSoftwareId, setLicSoftwareId] = useState("");
  const [licCampusId, setLicCampusId] = useState("");
  const [licType, setLicType] = useState<"per_device" | "per_user" | "site" | "subscription" | "open_source">("per_device");
  const [licSeats, setLicSeats] = useState("25");
  const [licValidFrom, setLicValidFrom] = useState("");
  const [licValidTo, setLicValidTo] = useState("");
  const [licPurchaseRef, setLicPurchaseRef] = useState("");
  const [licSecretRef, setLicSecretRef] = useState("");

  // Seat assignment & removal
  const [instLicId, setInstLicId] = useState("");
  const [instAssetId, setInstAssetId] = useState("");
  const [instUserId, setInstUserId] = useState("");
  const [removeInstallId, setRemoveInstallId] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [duties, sw, lics] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.software(),
        itApi.licences(),
      ]);
      setCaps(deriveItCapabilities(duties));
      setSoftware(sw);
      setLicences(lics);
      const firstSw = sw[0];
      if (!licSoftwareId && firstSw) setLicSoftwareId(firstSw.id);
      const firstLic = lics[0];
      if (!instLicId && firstLic) setInstLicId(firstLic.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load software & licence records.");
    } finally {
      setLoading(false);
    }
  }, [licSoftwareId, instLicId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleSaveSoftware(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.saveSoftware({
        name: swName.trim(),
        publisher: swPublisher.trim() || undefined,
        version: swVersion.trim() || undefined,
        category: swCategory,
      });
      setNotice("Software catalogue item saved.");
      setSwName("");
      setSwPublisher("");
      setSwVersion("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save software item.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveLicence(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.saveLicence({
        software_id: licSoftwareId,
        campus_id: licCampusId.trim() || undefined,
        licence_type: licType,
        seats: licType === "site" || licType === "open_source" ? undefined : Number(licSeats),
        valid_from: licValidFrom || undefined,
        valid_to: licValidTo || undefined,
        purchase_ref: licPurchaseRef.trim() || undefined,
        secret_ref: licSecretRef.trim() || undefined,
      });
      setNotice("Licence entitlement saved. Secret-manager reference is never echoed back by the API.");
      setLicPurchaseRef("");
      setLicSecretRef("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save licence entitlement.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordInstall(e: React.FormEvent) {
    e.preventDefault();
    if (!instLicId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await itApi.recordInstall(instLicId, {
        asset_id: instAssetId.trim() || undefined,
        user_id: instUserId.trim() || undefined,
      });
      setNotice(`Licence seat assigned (Install ID: ${res.id}).`);
      setInstAssetId("");
      setInstUserId("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Seat assignment failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveInstall(e: React.FormEvent) {
    e.preventDefault();
    if (!removeInstallId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.removeInstall(removeInstallId.trim());
      setNotice("Installation removed and licence seat freed.");
      setRemoveInstallId("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove installation.");
    } finally {
      setBusy(false);
    }
  }

  const swNameById = new Map(software.map((s) => [s.id, `${s.name}${s.version ? ` (${s.version})` : ""}`]));

  return (
    <div className="itm-stack">
      <PageHero
        title="Software & Licences"
        subtitle="Manage the school software catalogue, seat-enforced licence entitlements, compliance alerts, and device/user seat allocations."
      />

      <Banner
        kind="safety"
        message="Zero-Secret Policy: Never enter licence keys, activation codes, passwords, or tokens. M36 stores only the lowercase name of an entry in your school's external secret manager (e.g., vault/m36/office-suite), and the API returns only whether a reference exists."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {caps.canManageSoftware ? (
        <div className="itm-two-col">
          <GlassCard title="Add Software Catalogue Entry">
            <form onSubmit={handleSaveSoftware} className="itm-stack">
              <div className="itm-form-grid">
                <div className="itm-field">
                  <label className="itm-label" htmlFor="sw-name">Software Name *</label>
                  <input id="sw-name" className="itm-input" value={swName} onChange={(e) => setSwName(e.target.value)} required placeholder="e.g., GeoGebra Classroom" />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="sw-pub">Publisher</label>
                  <input id="sw-pub" className="itm-input" value={swPublisher} onChange={(e) => setSwPublisher(e.target.value)} />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="sw-ver">Version</label>
                  <input id="sw-ver" className="itm-input" value={swVersion} onChange={(e) => setSwVersion(e.target.value)} />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="sw-cat">Category</label>
                  <select id="sw-cat" className="itm-select" value={swCategory} onChange={(e) => setSwCategory(e.target.value)}>
                    <option value="application">Application</option>
                    <option value="operating_system">Operating System</option>
                    <option value="security">Security</option>
                    <option value="learning">Learning</option>
                    <option value="utility">Utility</option>
                    <option value="other">Other</option>
                  </select>
                </div>
              </div>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                Save Software
              </button>
            </form>
          </GlassCard>

          <GlassCard title="Create Licence Entitlement">
            <form onSubmit={handleSaveLicence} className="itm-stack">
              <div className="itm-form-grid">
                <div className="itm-field">
                  <label className="itm-label" htmlFor="lc-sw">Software *</label>
                  <select id="lc-sw" className="itm-select" value={licSoftwareId} onChange={(e) => setLicSoftwareId(e.target.value)} required>
                    <option value="">Select software...</option>
                    {software.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} {s.version ? `(${s.version})` : ""}</option>
                    ))}
                  </select>
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="lc-type">Entitlement Type *</label>
                  <select id="lc-type" className="itm-select" value={licType} onChange={(e) => setLicType(e.target.value as "per_device" | "per_user" | "site" | "subscription" | "open_source")}>
                    <option value="per_device">Per Device</option>
                    <option value="per_user">Per User (Staff)</option>
                    <option value="site">Site Licence</option>
                    <option value="subscription">Subscription</option>
                    <option value="open_source">Open Source</option>
                  </select>
                </div>
                {licType !== "site" && licType !== "open_source" ? (
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="lc-seats">Seat Count *</label>
                    <input id="lc-seats" type="number" min="1" className="itm-input itm-tabular" value={licSeats} onChange={(e) => setLicSeats(e.target.value)} required />
                  </div>
                ) : null}
                <div className="itm-field">
                  <label className="itm-label" htmlFor="lc-campus">Campus (Optional)</label>
                  <CampusSelect id="lc-campus" className="itm-input" value={licCampusId} onChange={setLicCampusId} />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="lc-from">Valid From</label>
                  <input id="lc-from" type="date" className="itm-input" value={licValidFrom} onChange={(e) => setLicValidFrom(e.target.value)} />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="lc-to">Valid To</label>
                  <input id="lc-to" type="date" className="itm-input" value={licValidTo} onChange={(e) => setLicValidTo(e.target.value)} />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="lc-pref">Purchase Reference</label>
                  <input id="lc-pref" className="itm-input" value={licPurchaseRef} onChange={(e) => setLicPurchaseRef(e.target.value)} />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="lc-sref">Secret Manager Entry Name (Never a Key)</label>
                  <input id="lc-sref" className="itm-input" value={licSecretRef} onChange={(e) => setLicSecretRef(e.target.value)} placeholder="e.g., vault/m36/office-suite" />
                </div>
              </div>
              <button type="submit" className="itm-btn itm-btn-gold" disabled={busy || software.length === 0}>
                Save Licence
              </button>
            </form>
          </GlassCard>
        </div>
      ) : null}

      {caps.canManageSoftware ? (
        <div className="itm-two-col">
          <GlassCard title="Assign Seat (Record Installation)">
            <form onSubmit={handleRecordInstall} className="itm-form-grid">
              <div className="itm-field">
                <label className="itm-label" htmlFor="in-lic">Licence *</label>
                <select id="in-lic" className="itm-select" value={instLicId} onChange={(e) => setInstLicId(e.target.value)} required>
                  <option value="">Select licence...</option>
                  {licences.map((l) => (
                    <option key={l.id} value={l.id}>
                      {swNameById.get(l.software_id) ?? formatShortId(l.software_id)} ({formatLabel(l.licence_type)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="in-asset">Device (Per-Device)</label>
                <AssetSelect id="in-asset" className="itm-input" value={instAssetId} onChange={setInstAssetId} />
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="in-user">Staff User UUID (Per-User)</label>
                <PersonSelect kind="staff" idField="user" id="in-user" className="itm-input" value={instUserId} onChange={setInstUserId} />
              </div>
              <div className="itm-field justify-end">
                <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                  Assign Seat
                </button>
              </div>
            </form>
          </GlassCard>

          <GlassCard title="Remove Installation (Free Seat)">
            <form onSubmit={handleRemoveInstall} className="itm-actions">
              <input className="itm-input" value={removeInstallId} onChange={(e) => setRemoveInstallId(e.target.value)} required placeholder="Installation UUID to remove..." />
              <button type="submit" className="itm-btn itm-btn-danger" disabled={busy}>
                Remove
              </button>
            </form>
          </GlassCard>
        </div>
      ) : null}

      <GlassCard title="Licence Entitlements & Compliance">
        {loading ? (
          <EmptyState message="Loading licences..." />
        ) : licences.length === 0 ? (
          <EmptyState message="No software licences recorded in your scope." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Software</th>
                  <th>Type</th>
                  <th>Seat Usage</th>
                  <th>Validity</th>
                  <th>Secret Ref</th>
                  <th>Compliance</th>
                </tr>
              </thead>
              <tbody>
                {licences.map((l) => (
                  <tr key={l.id}>
                    <td className="font-semibold">{swNameById.get(l.software_id) ?? formatShortId(l.software_id)}</td>
                    <td>{formatLabel(l.licence_type)}</td>
                    <td className="itm-tabular">
                      {l.seats_in_use} / {l.seats ?? "Unlimited"}
                    </td>
                    <td className="itm-tabular">
                      {l.valid_from ?? "—"} → {l.valid_to ?? "—"}
                    </td>
                    <td>
                      {l.has_secret_ref ? (
                        <span className="itm-pill itm-pill-info">Secret Ref On File</span>
                      ) : (
                        <span className="itm-muted">None</span>
                      )}
                    </td>
                    <td><StatusPill status={l.compliance} /></td>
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
