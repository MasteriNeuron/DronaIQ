"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  deriveItCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  IT_CONDITIONS,
  IT_OP_STATUSES,
  itApi,
  type ItAsset,
  type ItAssetHistory,
  type ItCapabilities,
  type ItDocumentLink,
} from "../../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  PageHero,
  StatusPill,
  WipeStatusBadge,
} from "../../_components/ItAssetsUI";

const GENERIC_TRANSITIONS = [
  "registered",
  "configured",
  "available",
  "in_service",
  "under_repair",
  "unavailable",
] as const;

export default function AssetDetailPage() {
  const params = useParams<{ id: string }>();
  const assetId = params?.id ?? "";

  const [asset, setAsset] = useState<ItAsset | null>(null);
  const [history, setHistory] = useState<ItAssetHistory | null>(null);
  const [docs, setDocs] = useState<ItDocumentLink[]>([]);
  const [caps, setCaps] = useState<ItCapabilities>(() => deriveItCapabilities([]));
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit metadata
  const [editName, setEditName] = useState("");
  const [editCondition, setEditCondition] = useState("good");
  const [editOpStatus, setEditOpStatus] = useState("operational");
  const [editLocationNote, setEditLocationNote] = useState("");

  // Transition
  const [nextState, setNextState] = useState<string>("available");
  const [transitionReason, setTransitionReason] = useState("");

  // Correction (IT Admin / Campus IT Admin only)
  const [corrField, setCorrField] = useState<"asset_tag" | "serial_no" | "manufacturer">("serial_no");
  const [corrValue, setCorrValue] = useState("");
  const [corrReason, setCorrReason] = useState("");

  // Inspection
  const [inspCondition, setInspCondition] = useState("good");
  const [inspEol, setInspEol] = useState(false);
  const [inspReplace, setInspReplace] = useState(false);
  const [inspNote, setInspNote] = useState("");

  // Retirement & Disposal (Maker-Checker)
  const [retireReason, setRetireReason] = useState("");
  const [retireDecisionNote, setRetireDecisionNote] = useState("");
  const [wipeStatus, setWipeStatus] = useState<"not_applicable" | "not_confirmed" | "confirmed">("not_confirmed");
  const [wipeRef, setWipeRef] = useState("");
  const [disposalMethod, setDisposalMethod] = useState("");

  // M25 Document Link
  const [docId, setDocId] = useState("");
  const [docKind, setDocKind] = useState("warranty");

  const load = useCallback(async () => {
    if (!assetId) return;
    setLoading(true);
    setError(null);
    try {
      const [duties, a] = await Promise.all([
        itApi.myDuties().catch(() => []),
        itApi.asset(assetId),
      ]);
      setCaps(deriveItCapabilities(duties));
      setAsset(a);
      setEditName(a.name);
      setEditCondition(a.condition);
      setEditOpStatus(a.op_status);
      setEditLocationNote(a.location_note ?? "");

      if (a.your_access === "full") {
        const [h, d] = await Promise.all([
          itApi.history(assetId).catch(() => null),
          itApi.documents("asset", assetId).catch(() => []),
        ]);
        setHistory(h);
        setDocs(d);
      } else {
        setHistory(null);
        setDocs([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load device details.");
    } finally {
      setLoading(false);
    }
  }, [assetId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const isDisposed = asset?.lifecycle === "disposed";
  const isFullAccess = asset?.your_access === "full";

  async function runAction(fn: () => Promise<unknown>, successMsg: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMsg);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <EmptyState message="Loading device record..." />;
  }

  if (!asset) {
    return (
      <div className="itm-stack">
        <Banner kind="error" message={error ?? "Device not found or outside your permitted scope."} />
        <Link href="/admin/it-assets/directory" className="itm-btn itm-btn-secondary">
          Back to Asset Directory
        </Link>
      </div>
    );
  }

  return (
    <div className="itm-stack">
      <PageHero
        eyebrow={`Asset Detail · Access Level: ${formatLabel(asset.your_access ?? "basic")}`}
        title={`${asset.asset_tag} — ${asset.name}`}
        subtitle={`${formatLabel(asset.type)}${asset.manufacturer ? ` · ${asset.manufacturer}` : ""}${asset.model ? ` ${asset.model}` : ""}`}
        actions={
          <div className="itm-actions">
            <Link href="/admin/it-assets/directory" className="itm-btn itm-btn-secondary">
              Directory
            </Link>
            {caps.canViewSecurity ? (
              <Link href={`/admin/it-assets/security?asset_id=${asset.id}`} className="itm-btn itm-btn-gold">
                Security Posture
              </Link>
            ) : null}
          </div>
        }
      />

      {asset.restricted ? (
        <Banner
          kind="safety"
          message={`RESTRICTED DEVICE: ${asset.restricted_reason ?? "Lost, stolen, or compromised report active."} Assignment, transfer, and return to available service are blocked until an IT administrator lifts the restriction.`}
        />
      ) : null}
      {isDisposed ? (
        <Banner
          kind="warn"
          message="This device is DISPOSED and permanently read-only. Metadata edits, transitions, and tag/serial corrections are blocked server-side."
        />
      ) : null}
      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Device Overview & Ownership">
        <div className="itm-kv-grid">
          <div className="itm-kv-item">
            <div className="itm-kv-label">Lifecycle State</div>
            <div className="itm-kv-val"><StatusPill status={asset.lifecycle} /></div>
          </div>
          <div className="itm-kv-item">
            <div className="itm-kv-label">Condition</div>
            <div className="itm-kv-val"><StatusPill status={asset.condition} /></div>
          </div>
          <div className="itm-kv-item">
            <div className="itm-kv-label">Operational Status</div>
            <div className="itm-kv-val"><StatusPill status={asset.op_status} /></div>
          </div>
          <div className="itm-kv-item">
            <div className="itm-kv-label">Campus / Room</div>
            <div className="itm-kv-val itm-tabular">
              {formatShortId(asset.campus_id)} / {formatShortId(asset.location_id)}
            </div>
          </div>
          {asset.serial_no !== undefined ? (
            <div className="itm-kv-item">
              <div className="itm-kv-label">Serial Number</div>
              <div className="itm-kv-val itm-tabular">{asset.serial_no ?? "—"}</div>
            </div>
          ) : null}
          <div className="itm-kv-item">
            <div className="itm-kv-label">Warranty Expires</div>
            <div className="itm-kv-val itm-tabular">{asset.warranty_expires_on ?? "—"}</div>
          </div>
          {asset.purchase_ref !== undefined ? (
            <div className="itm-kv-item">
              <div className="itm-kv-label">Purchase / M17 Link</div>
              <div className="itm-kv-val itm-tabular">
                {asset.fixed_asset_id ? `M17: ${formatShortId(asset.fixed_asset_id)}` : asset.purchase_ref ?? "—"}
              </div>
            </div>
          ) : null}
          {asset.wipe_status !== undefined || isDisposed ? (
            <div className="itm-kv-item">
              <div className="itm-kv-label">Data Wipe Status</div>
              <div className="itm-kv-val">
                <WipeStatusBadge status={asset.wipe_status} wipeRef={asset.wipe_ref} />
              </div>
            </div>
          ) : null}
          {asset.version !== undefined ? (
            <div className="itm-kv-item">
              <div className="itm-kv-label">Record Version</div>
              <div className="itm-kv-val itm-tabular">v{asset.version}</div>
            </div>
          ) : null}
        </div>
      </GlassCard>

      {!isDisposed && caps.canWriteAssets ? (
        <div className="itm-two-col">
          <GlassCard title="Lifecycle Transition">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () =>
                    itApi.transition(asset.id, {
                      to: nextState,
                      reason: transitionReason.trim() || undefined,
                      expected_version: asset.version,
                    }),
                  `Transitioned device to ${formatLabel(nextState)}.`,
                );
              }}
              className="itm-stack"
            >
              <div className="itm-field">
                <label className="itm-label" htmlFor="tr-state">Target Lifecycle State</label>
                <select id="tr-state" className="itm-select" value={nextState} onChange={(e) => setNextState(e.target.value)}>
                  {GENERIC_TRANSITIONS.map((st) => (
                    <option key={st} value={st}>{formatLabel(st)}</option>
                  ))}
                </select>
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="tr-reason">Reason (Optional, 3+ chars)</label>
                <input id="tr-reason" className="itm-input" value={transitionReason} onChange={(e) => setTransitionReason(e.target.value)} placeholder="e.g., Imaged and ready for issue" />
              </div>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                Apply Transition
              </button>
            </form>
          </GlassCard>

          <GlassCard title="Update Metadata (Optimistic Lock)">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () =>
                    itApi.updateAsset(asset.id, {
                      name: editName.trim(),
                      condition: editCondition,
                      op_status: editOpStatus,
                      location_note: editLocationNote.trim() || null,
                      expected_version: asset.version,
                    }),
                  "Device metadata updated.",
                );
              }}
              className="itm-stack"
            >
              <div className="itm-field">
                <label className="itm-label" htmlFor="ed-name">Device Name</label>
                <input id="ed-name" className="itm-input" value={editName} onChange={(e) => setEditName(e.target.value)} required />
              </div>
              <div className="itm-form-grid">
                <div className="itm-field">
                  <label className="itm-label" htmlFor="ed-cond">Condition</label>
                  <select id="ed-cond" className="itm-select" value={editCondition} onChange={(e) => setEditCondition(e.target.value)}>
                    {IT_CONDITIONS.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                  </select>
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="ed-op">Operational Status</label>
                  <select id="ed-op" className="itm-select" value={editOpStatus} onChange={(e) => setEditOpStatus(e.target.value)}>
                    {IT_OP_STATUSES.map((o) => <option key={o} value={o}>{formatLabel(o)}</option>)}
                  </select>
                </div>
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="ed-locnote">Location Note</label>
                <input id="ed-locnote" className="itm-input" value={editLocationNote} onChange={(e) => setEditLocationNote(e.target.value)} />
              </div>
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                Save Changes (v{asset.version ?? 1})
              </button>
            </form>
          </GlassCard>
        </div>
      ) : null}

      {!isDisposed && (caps.canCorrectAsset || caps.canEditPosture || caps.canWriteAssets) ? (
        <div className="itm-two-col">
          {caps.canCorrectAsset ? (
            <GlassCard title="Audited Identifier Correction (IT Admin Only)">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(
                    () =>
                      itApi.correctAsset(asset.id, {
                        field: corrField,
                        value: corrValue.trim(),
                        reason: corrReason.trim(),
                      }),
                    `Corrected ${formatLabel(corrField)} and recorded old value in audit trail.`,
                  );
                }}
                className="itm-stack"
              >
                <div className="itm-form-grid">
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="cr-field">Field</label>
                    <select id="cr-field" className="itm-select" value={corrField} onChange={(e) => setCorrField(e.target.value as "asset_tag" | "serial_no" | "manufacturer")}>
                      <option value="serial_no">Serial Number</option>
                      <option value="asset_tag">Asset Tag</option>
                      <option value="manufacturer">Manufacturer</option>
                    </select>
                  </div>
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="cr-val">New Value</label>
                    <input id="cr-val" className="itm-input" value={corrValue} onChange={(e) => setCorrValue(e.target.value)} required />
                  </div>
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="cr-reason">Mandatory Audit Reason (5+ chars)</label>
                  <input id="cr-reason" className="itm-input" value={corrReason} onChange={(e) => setCorrReason(e.target.value)} required placeholder="e.g., Label typo verified against chassis" />
                </div>
                <button type="submit" className="itm-btn itm-btn-gold" disabled={busy}>
                  Apply Correction
                </button>
              </form>
            </GlassCard>
          ) : null}

          <GlassCard title="Record Physical Inspection">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () =>
                    itApi.addInspection(asset.id, {
                      condition: inspCondition,
                      end_of_life: inspEol,
                      replace_recommended: inspReplace,
                      note: inspNote.trim() || undefined,
                    }),
                  "Inspection recorded.",
                );
              }}
              className="itm-stack"
            >
              <div className="itm-field">
                <label className="itm-label" htmlFor="in-cond">Observed Condition</label>
                <select id="in-cond" className="itm-select" value={inspCondition} onChange={(e) => setInspCondition(e.target.value)}>
                  {IT_CONDITIONS.map((c) => <option key={c} value={c}>{formatLabel(c)}</option>)}
                </select>
              </div>
              <div className="itm-actions">
                <label style={{ fontSize: "0.84rem", display: "flex", gap: "0.4rem", alignItems: "center" }}>
                  <input type="checkbox" checked={inspEol} onChange={(e) => setInspEol(e.target.checked)} />
                  End of Life
                </label>
                <label style={{ fontSize: "0.84rem", display: "flex", gap: "0.4rem", alignItems: "center" }}>
                  <input type="checkbox" checked={inspReplace} onChange={(e) => setInspReplace(e.target.checked)} />
                  Replacement Recommended
                </label>
              </div>
              <div className="itm-field">
                <label className="itm-label" htmlFor="in-note">Inspection Note</label>
                <input id="in-note" className="itm-input" value={inspNote} onChange={(e) => setInspNote(e.target.value)} placeholder="Condition observations" />
              </div>
              <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                Save Inspection
              </button>
            </form>
          </GlassCard>
        </div>
      ) : null}

      {!isDisposed && (caps.canWriteAssets || caps.canRetireApproveOrDispose) ? (
        <GlassCard title="Maker-Checker Retirement & Disposal">
          <Banner
            kind="info"
            message="Separation of duties is enforced in PostgreSQL: retirement must be approved by a different IT administrator than the requester, and disposal must be performed by a different IT administrator than the retirer. Confirmed data wipe requires a process reference."
          />
          <div className="itm-two-col" style={{ marginTop: "1rem" }}>
            {asset.lifecycle !== "retired" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(
                    () => itApi.requestRetire(asset.id, retireReason.trim()),
                    "Retirement request submitted for review by a different IT administrator.",
                  );
                }}
                className="itm-stack"
              >
                <div className="itm-field">
                  <label className="itm-label" htmlFor="ret-reason">Request Retirement Reason (5+ chars)</label>
                  <input id="ret-reason" className="itm-input" value={retireReason} onChange={(e) => setRetireReason(e.target.value)} required placeholder="e.g., Beyond economical repair" />
                </div>
                <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                  Request Retirement
                </button>
              </form>
            ) : null}

            {caps.canRetireApproveOrDispose && asset.retire_requested_at && asset.lifecycle !== "retired" ? (
              <div className="itm-stack">
                <div className="itm-field">
                  <label className="itm-label" htmlFor="ret-note">Decision Note (Required to Decline)</label>
                  <input id="ret-note" className="itm-input" value={retireDecisionNote} onChange={(e) => setRetireDecisionNote(e.target.value)} placeholder="Review note" />
                </div>
                <div className="itm-actions">
                  <button
                    type="button"
                    className="itm-btn itm-btn-gold"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => itApi.decideRetire(asset.id, { approve: true, note: retireDecisionNote.trim() || undefined }),
                        "Retirement approved.",
                      )
                    }
                  >
                    Approve Retirement
                  </button>
                  <button
                    type="button"
                    className="itm-btn itm-btn-danger"
                    disabled={busy}
                    onClick={() =>
                      void runAction(
                        () => itApi.decideRetire(asset.id, { approve: false, note: retireDecisionNote.trim() }),
                        "Retirement declined.",
                      )
                    }
                  >
                    Decline Retirement
                  </button>
                </div>
              </div>
            ) : null}

            {caps.canRetireApproveOrDispose && asset.lifecycle === "retired" ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(
                    () =>
                      itApi.dispose(asset.id, {
                        wipe_status: wipeStatus,
                        wipe_ref: wipeStatus === "confirmed" ? wipeRef.trim() : undefined,
                        method: disposalMethod.trim(),
                      }),
                    "Device disposed with recorded wipe status.",
                  );
                }}
                className="itm-stack"
              >
                <div className="itm-field">
                  <label className="itm-label" htmlFor="dp-wipe">Data Wipe Status *</label>
                  <select id="dp-wipe" className="itm-select" value={wipeStatus} onChange={(e) => setWipeStatus(e.target.value as "not_applicable" | "not_confirmed" | "confirmed")}>
                    <option value="not_confirmed">Not Confirmed (Flagged)</option>
                    <option value="confirmed">Confirmed (Requires Process Ref)</option>
                    <option value="not_applicable">Not Applicable (No Storage)</option>
                  </select>
                </div>
                {wipeStatus === "confirmed" ? (
                  <div className="itm-field">
                    <label className="itm-label" htmlFor="dp-ref">Wipe Process Reference *</label>
                    <input id="dp-ref" className="itm-input" value={wipeRef} onChange={(e) => setWipeRef(e.target.value)} required placeholder="e.g., WIPE-JOB-2291" />
                  </div>
                ) : null}
                <div className="itm-field">
                  <label className="itm-label" htmlFor="dp-method">Disposal Method *</label>
                  <input id="dp-method" className="itm-input" value={disposalMethod} onChange={(e) => setDisposalMethod(e.target.value)} required placeholder="e.g., Certified e-waste recycler" />
                </div>
                <button type="submit" className="itm-btn itm-btn-danger" disabled={busy}>
                  Record Final Disposal
                </button>
              </form>
            ) : null}
          </div>
        </GlassCard>
      ) : null}

      {isFullAccess ? (
        <div className="itm-two-col">
          <GlassCard title="Linked M25 Documents">
            {caps.canWriteAssets ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(
                    () =>
                      itApi.linkDocument({
                        ref_type: "asset",
                        ref_id: asset.id,
                        document_id: docId.trim(),
                        kind: docKind,
                      }),
                    "Document linked via M25.",
                  );
                }}
                className="itm-form-grid"
                style={{ marginBottom: "0.9rem" }}
              >
                <div className="itm-field">
                  <label className="itm-label" htmlFor="doc-id">M25 Document UUID</label>
                  <input id="doc-id" className="itm-input" value={docId} onChange={(e) => setDocId(e.target.value)} required />
                </div>
                <div className="itm-field">
                  <label className="itm-label" htmlFor="doc-kind">Kind</label>
                  <select id="doc-kind" className="itm-select" value={docKind} onChange={(e) => setDocKind(e.target.value)}>
                    <option value="invoice">Invoice</option>
                    <option value="warranty">Warranty</option>
                    <option value="contract">Contract</option>
                    <option value="service_report">Service Report</option>
                    <option value="disposal">Disposal</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="itm-field" style={{ justifyContent: "flex-end" }}>
                  <button type="submit" className="itm-btn itm-btn-secondary" disabled={busy}>
                    Link Document
                  </button>
                </div>
              </form>
            ) : null}
            {docs.length === 0 ? (
              <EmptyState message="No M25 documents linked to this device." />
            ) : (
              <div className="itm-table-wrap">
                <table className="itm-table">
                  <thead>
                    <tr>
                      <th>Kind</th>
                      <th>M25 Document ID</th>
                      <th>Linked At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr key={d.id}>
                        <td><StatusPill status={d.kind} /></td>
                        <td className="itm-tabular">{formatShortId(d.document_id)}</td>
                        <td className="itm-tabular">{formatDateTime(d.linked_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>

          <GlassCard title="Lifecycle & Activity Timeline">
            {!history ? (
              <EmptyState message="History not available for this access level." />
            ) : (
              <div className="itm-stack" style={{ gap: "0.65rem" }}>
                {history.lifecycle.map((ev, i) => (
                  <div key={ev.id ?? i} className="itm-kv-item">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
                      <strong>
                        {ev.from_state ? `${formatLabel(ev.from_state)} → ` : ""}
                        {formatLabel(ev.to_state)}
                      </strong>
                      <span className="itm-muted itm-tabular" style={{ fontSize: "0.78rem" }}>
                        {formatDateTime(ev.created_at)}
                      </span>
                    </div>
                    {ev.reason ? <div className="itm-muted" style={{ fontSize: "0.8rem", marginTop: "0.2rem" }}>{ev.reason}</div> : null}
                  </div>
                ))}
                {history.relocations.length > 0 ? (
                  <div className="itm-muted" style={{ fontSize: "0.8rem" }}>
                    Relocations recorded: {history.relocations.length} · Inspections: {history.inspections.length} · Assignments: {history.assignments.length}
                  </div>
                ) : null}
              </div>
            )}
          </GlassCard>
        </div>
      ) : null}
    </div>
  );
}
