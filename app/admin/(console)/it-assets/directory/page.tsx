"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatLabel,
  formatShortId,
  IT_ASSET_TYPES,
  IT_CONDITIONS,
  IT_LIFECYCLES,
  itApi,
  makeItIdempotencyKey,
  type ItAsset,
  type ItCapabilities,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  IntegrationBoundaryNote,
  PageHero,
  StatusPill,
} from "../_components/ItAssetsUI";

export default function AssetDirectoryPage() {
  const [assets, setAssets] = useState<ItAsset[]>([]);
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [lifecycleFilter, setLifecycleFilter] = useState("");
  const [campusFilter, setCampusFilter] = useState("");
  const [locationFilter, setLocationFilter] = useState("");

  // Panels
  const [showRegister, setShowRegister] = useState(false);
  const [showFixedImport, setShowFixedImport] = useState(false);

  // New Asset Form
  const [campusId, setCampusId] = useState("");
  const [assetTag, setAssetTag] = useState("");
  const [name, setName] = useState("");
  const [type, setType] = useState<string>("laptop");
  const [typeLabel, setTypeLabel] = useState("");
  const [manufacturer, setManufacturer] = useState("");
  const [model, setModel] = useState("");
  const [serialNo, setSerialNo] = useState("");
  const [purchaseDate, setPurchaseDate] = useState("");
  const [warrantyExpiresOn, setWarrantyExpiresOn] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [purchaseRef, setPurchaseRef] = useState("");
  const [locationId, setLocationId] = useState("");
  const [condition, setCondition] = useState<string>("good");
  const [lifecycle, setLifecycle] = useState<"received" | "registered">("registered");

  // Fixed Asset Import Form (M17 link only)
  const [fixedAssetId, setFixedAssetId] = useState("");
  const [fixedType, setFixedType] = useState<string>("laptop");
  const [fixedTypeLabel, setFixedTypeLabel] = useState("");
  const [fixedCampusId, setFixedCampusId] = useState("");
  const [fixedLocationId, setFixedLocationId] = useState("");

  // Duplicate check
  const [dupMatches, setDupMatches] = useState<ItAsset[] | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [duties, list] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.assets({
          q: q.trim() || undefined,
          type: typeFilter || undefined,
          lifecycle: lifecycleFilter || undefined,
          campus_id: campusFilter.trim() || undefined,
          location_id: locationFilter.trim() || undefined,
          limit: 100,
        }),
      ]);
      setCaps(deriveItCapabilities(duties));
      setAssets(list);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load asset directory.");
    } finally {
      setLoading(false);
    }
  }, [q, typeFilter, lifecycleFilter, campusFilter, locationFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleCheckDuplicates() {
    if (!assetTag.trim() && !serialNo.trim()) {
      setError("Enter an asset tag or serial number to check for duplicates.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await itApi.duplicates({
        asset_tag: assetTag.trim() || undefined,
        serial_no: serialNo.trim() || undefined,
      });
      setDupMatches(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Duplicate check failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await itApi.createAsset({
        campus_id: campusId.trim(),
        asset_tag: assetTag.trim(),
        name: name.trim(),
        type,
        type_label: type === "other" ? typeLabel.trim() : undefined,
        manufacturer: manufacturer.trim() || undefined,
        model: model.trim() || undefined,
        serial_no: serialNo.trim() || undefined,
        purchase_date: purchaseDate || undefined,
        warranty_expires_on: warrantyExpiresOn || undefined,
        vendor_id: vendorId.trim() || undefined,
        purchase_ref: purchaseRef.trim() || undefined,
        location_id: locationId.trim() || undefined,
        condition,
        lifecycle,
        idempotency_key: makeItIdempotencyKey("asset-reg"),
      });
      setNotice(`Registered device ${created.asset_tag} (${created.name}).`);
      setAssetTag("");
      setName("");
      setSerialNo("");
      setDupMatches(null);
      setShowRegister(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to register device.");
    } finally {
      setBusy(false);
    }
  }

  async function handleFixedImport(e: React.FormEvent) {
    e.preventDefault();
    if (!fixedAssetId.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await itApi.assetFromFixed(fixedAssetId.trim(), {
        type: fixedType,
        type_label: fixedType === "other" ? fixedTypeLabel.trim() : undefined,
        campus_id: fixedCampusId.trim() || undefined,
        location_id: fixedLocationId.trim() || undefined,
      });
      setNotice(`Linked M17 finance asset and registered ${created.asset_tag}.`);
      setFixedAssetId("");
      setShowFixedImport(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register from M17 finance asset.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="itm-stack">
      <PageHero
        title="Asset Directory"
        subtitle="Authoritative IT equipment and classroom device register with campus isolation, duplicate checks, and M17 finance asset linking."
        actions={
          caps.canWriteAssets ? (
            <div className="itm-actions">
              <button
                type="button"
                className="itm-btn itm-btn-gold"
                onClick={() => {
                  setShowRegister((v) => !v);
                  setShowFixedImport(false);
                }}
              >
                {showRegister ? "Close Registration" : "Register Device"}
              </button>
              <button
                type="button"
                className="itm-btn itm-btn-secondary"
                onClick={() => {
                  setShowFixedImport((v) => !v);
                  setShowRegister(false);
                }}
              >
                {showFixedImport ? "Close M17 Link" : "Link M17 Finance Asset"}
              </button>
            </div>
          ) : null
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <IntegrationBoundaryNote message="QR / Asset Tags: Asset tags are non-secret identifiers (letters, digits, ., _, -). There is deliberately no public QR route—resolving any device requires a signed-in IT duty holder. M17 has no stock-to-asset or spare-part issue contract." />

      {showRegister && caps.canWriteAssets ? (
        <GlassCard
          title="Register New IT Asset"
          actions={
            <button
              type="button"
              className="itm-btn itm-btn-secondary itm-btn-sm"
              disabled={busy}
              onClick={() => void handleCheckDuplicates()}
            >
              Check Tag / Serial Duplicates
            </button>
          }
        >
          {dupMatches ? (
            <div style={{ marginBottom: "0.9rem" }}>
              <Banner
                kind={dupMatches.length > 0 ? "warn" : "success"}
                message={
                  dupMatches.length > 0
                    ? `Duplicate warning: ${dupMatches.length} existing device(s) matched (${dupMatches.map((d) => d.asset_tag).join(", ")}).`
                    : "No duplicate tag or serial found in your school."
                }
              />
            </div>
          ) : null}
          <form onSubmit={handleRegister} className="itm-form-grid">
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-campus">Campus UUID *</label>
              <input id="reg-campus" className="itm-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} required placeholder="Campus UUID" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-tag">Asset Tag *</label>
              <input id="reg-tag" className="itm-input" value={assetTag} onChange={(e) => setAssetTag(e.target.value)} required placeholder="e.g., LAP-0042" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-name">Device Name *</label>
              <input id="reg-name" className="itm-input" value={name} onChange={(e) => setName(e.target.value)} required placeholder="e.g., Science Lab Laptop 04" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-type">Category / Type *</label>
              <select id="reg-type" className="itm-select" value={type} onChange={(e) => setType(e.target.value)}>
                {IT_ASSET_TYPES.map((t) => (
                  <option key={t} value={t}>{formatLabel(t)}</option>
                ))}
              </select>
            </div>
            {type === "other" ? (
              <div className="itm-field">
                <label className="itm-label" htmlFor="reg-typelabel">Custom Type Label *</label>
                <input id="reg-typelabel" className="itm-input" value={typeLabel} onChange={(e) => setTypeLabel(e.target.value)} required placeholder="Specify device kind" />
              </div>
            ) : null}
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-mfg">Manufacturer</label>
              <input id="reg-mfg" className="itm-input" value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} placeholder="e.g., Lenovo" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-model">Model</label>
              <input id="reg-model" className="itm-input" value={model} onChange={(e) => setModel(e.target.value)} placeholder="e.g., ThinkPad E14" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-serial">Serial Number</label>
              <input id="reg-serial" className="itm-input" value={serialNo} onChange={(e) => setSerialNo(e.target.value)} placeholder="Alphanumeric serial" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-cond">Condition</label>
              <select id="reg-cond" className="itm-select" value={condition} onChange={(e) => setCondition(e.target.value)}>
                {IT_CONDITIONS.map((c) => (
                  <option key={c} value={c}>{formatLabel(c)}</option>
                ))}
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-life">Initial State</label>
              <select id="reg-life" className="itm-select" value={lifecycle} onChange={(e) => setLifecycle(e.target.value as "received" | "registered")}>
                <option value="registered">Registered</option>
                <option value="received">Received</option>
              </select>
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-pdate">Purchase Date</label>
              <input id="reg-pdate" type="date" className="itm-input" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-wdate">Warranty Expires On</label>
              <input id="reg-wdate" type="date" className="itm-input" value={warrantyExpiresOn} onChange={(e) => setWarrantyExpiresOn(e.target.value)} />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-vendor">M17 Vendor UUID (Optional)</label>
              <input id="reg-vendor" className="itm-input" value={vendorId} onChange={(e) => setVendorId(e.target.value)} placeholder="Approved vendor UUID" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-pref">Purchase Ref (Optional)</label>
              <input id="reg-pref" className="itm-input" value={purchaseRef} onChange={(e) => setPurchaseRef(e.target.value)} placeholder="PO / Invoice ref" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="reg-loc">M23 Room Location UUID (Optional)</label>
              <input id="reg-loc" className="itm-input" value={locationId} onChange={(e) => setLocationId(e.target.value)} placeholder="Room UUID at same campus" />
            </div>
            <div className="itm-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                {busy ? "Registering..." : "Register Device"}
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      {showFixedImport && caps.canWriteAssets ? (
        <GlassCard title="Register From M17 Finance Fixed Asset (Link Only)">
          <form onSubmit={handleFixedImport} className="itm-form-grid">
            <div className="itm-field">
              <label className="itm-label" htmlFor="fa-id">M17 Fixed Asset UUID *</label>
              <input id="fa-id" className="itm-input" value={fixedAssetId} onChange={(e) => setFixedAssetId(e.target.value)} required placeholder="IT / AV fixed_assets UUID" />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="fa-type">Device Type *</label>
              <select id="fa-type" className="itm-select" value={fixedType} onChange={(e) => setFixedType(e.target.value)}>
                {IT_ASSET_TYPES.map((t) => (
                  <option key={t} value={t}>{formatLabel(t)}</option>
                ))}
              </select>
            </div>
            {fixedType === "other" ? (
              <div className="itm-field">
                <label className="itm-label" htmlFor="fa-label">Type Label *</label>
                <input id="fa-label" className="itm-input" value={fixedTypeLabel} onChange={(e) => setFixedTypeLabel(e.target.value)} required />
              </div>
            ) : null}
            <div className="itm-field">
              <label className="itm-label" htmlFor="fa-campus">Campus UUID (Optional)</label>
              <input id="fa-campus" className="itm-input" value={fixedCampusId} onChange={(e) => setFixedCampusId(e.target.value)} />
            </div>
            <div className="itm-field">
              <label className="itm-label" htmlFor="fa-loc">M23 Room UUID (Optional)</label>
              <input id="fa-loc" className="itm-input" value={fixedLocationId} onChange={(e) => setFixedLocationId(e.target.value)} />
            </div>
            <div className="itm-field" style={{ justifyContent: "flex-end" }}>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                {busy ? "Linking..." : "Register From Finance Asset"}
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard title="Filter Registry">
        <div className="itm-form-grid">
          <div className="itm-field">
            <label className="itm-label" htmlFor="flt-q">Search Tag / Name / Model</label>
            <input id="flt-q" className="itm-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search..." />
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="flt-type">Category</label>
            <select id="flt-type" className="itm-select" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
              <option value="">All Categories</option>
              {IT_ASSET_TYPES.map((t) => (
                <option key={t} value={t}>{formatLabel(t)}</option>
              ))}
            </select>
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="flt-life">Lifecycle State</label>
            <select id="flt-life" className="itm-select" value={lifecycleFilter} onChange={(e) => setLifecycleFilter(e.target.value)}>
              <option value="">All States</option>
              {IT_LIFECYCLES.map((l) => (
                <option key={l} value={l}>{formatLabel(l)}</option>
              ))}
            </select>
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="flt-campus">Campus UUID</label>
            <input id="flt-campus" className="itm-input" value={campusFilter} onChange={(e) => setCampusFilter(e.target.value)} placeholder="Optional campus filter" />
          </div>
          <div className="itm-field">
            <label className="itm-label" htmlFor="flt-loc">Room / Location UUID</label>
            <input id="flt-loc" className="itm-input" value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)} placeholder="Optional M23 room filter" />
          </div>
        </div>
      </GlassCard>

      <GlassCard title={`Devices (${assets.length})`}>
        {loading ? (
          <EmptyState message="Loading IT asset registry..." />
        ) : assets.length === 0 ? (
          <EmptyState message="No devices match the current filters within your permitted duty and campus scope." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Asset Tag & Name</th>
                  <th>Category</th>
                  <th>Manufacturer / Model</th>
                  <th>Lifecycle</th>
                  <th>Condition & Ops</th>
                  <th>Campus / Location</th>
                  <th>Flags</th>
                </tr>
              </thead>
              <tbody>
                {assets.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <Link
                        href={`/admin/it-assets/directory/${a.id}`}
                        style={{ fontWeight: 700, color: "var(--itm-navy)", textDecoration: "underline" }}
                      >
                        {a.asset_tag}
                      </Link>
                      <div style={{ fontSize: "0.82rem" }}>{a.name}</div>
                    </td>
                    <td>{formatLabel(a.type)}</td>
                    <td>
                      <div>{a.manufacturer ?? "—"}</div>
                      <div className="itm-muted" style={{ fontSize: "0.78rem" }}>{a.model ?? "—"}</div>
                    </td>
                    <td>
                      <StatusPill status={a.lifecycle} />
                    </td>
                    <td>
                      <div className="itm-actions">
                        <StatusPill status={a.condition} />
                        <StatusPill status={a.op_status} />
                      </div>
                    </td>
                    <td className="itm-tabular" style={{ fontSize: "0.8rem" }}>
                      <div>Campus: {formatShortId(a.campus_id)}</div>
                      <div className="itm-muted">Room: {formatShortId(a.location_id)}</div>
                    </td>
                    <td>
                      <div className="itm-actions">
                        {a.restricted ? <StatusPill status="restricted" /> : null}
                        {a.warranty_expires_on ? (
                          <span className="itm-pill itm-pill-neutral itm-tabular">
                            W: {a.warranty_expires_on}
                          </span>
                        ) : null}
                      </div>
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
