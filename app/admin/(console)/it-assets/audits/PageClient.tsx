"use client";

import { useCallback, useEffect, useState } from "react";
import {
  IT_ASSET_TYPES,
  IT_CONDITIONS,
  ItApiError,
  deriveItCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  itApi,
  type ItAuditCampaign,
  type ItAuditItem,
  type ItDuty,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ItAssetsUI";

const AUDIT_STATUSES = ["draft", "open", "submitted", "approved", "closed"] as const;

export default function AssetAuditsPage() {
  const [duties, setDuties] = useState<ItDuty[]>([]);
  const [campaigns, setCampaigns] = useState<ItAuditCampaign[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ItAuditCampaign | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create campaign form
  const [showCreate, setShowCreate] = useState(false);
  const [campusId, setCampusId] = useState("");
  const [name, setName] = useState("");
  const [scopeType, setScopeType] = useState("");
  const [dueOn, setDueOn] = useState("");

  // Assign verifier form
  const [assignUserId, setAssignUserId] = useState("");
  const [assignLocationId, setAssignLocationId] = useState("");

  // Verify item state
  const [verifyingItem, setVerifyingItem] = useState<ItAuditItem | null>(null);
  const [verifyResult, setVerifyResult] = useState<"verified" | "missing" | "condition_issue">("verified");
  const [foundLocationId, setFoundLocationId] = useState("");
  const [foundSerial, setFoundSerial] = useState("");
  const [verifyCondition, setVerifyCondition] = useState("");
  const [verifyNote, setVerifyNote] = useState("");

  // Resolve discrepancy state
  const [resolvingItem, setResolvingItem] = useState<ItAuditItem | null>(null);
  const [resolutionText, setResolutionText] = useState("");

  const caps = deriveItCapabilities(duties);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, list] = await Promise.all([
        itApi.myDuties().catch(() => [] as ItDuty[]),
        itApi.audits(statusFilter || undefined),
      ]);
      setDuties(myDuties);
      setCampaigns(list);
    } catch (e) {
      setError(e instanceof ItApiError ? e.message : "Could not load audit campaigns.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    setError(null);
    try {
      const data = await itApi.audit(id);
      setDetail(data);
    } catch (e) {
      setError(e instanceof ItApiError ? e.message : "Could not load audit campaign details.");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadList();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadList]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!selectedId) {
        setDetail(null);
      } else {
        void loadDetail(selectedId);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadDetail]);

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    if (!campusId.trim() || !name.trim()) {
      setError("Campus ID and campaign name are required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await itApi.createAudit({
        campus_id: campusId.trim(),
        name: name.trim(),
        scope_type: scopeType || undefined,
        due_on: dueOn || undefined,
      });
      setNotice(`Audit campaign "${created.name}" created in draft status.`);
      setShowCreate(false);
      setName("");
      setScopeType("");
      setDueOn("");
      await loadList();
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Failed to create audit campaign.");
    } finally {
      setBusy(false);
    }
  }

  async function runLifecycleAction(
    action: "open" | "submit" | "approve" | "close",
    campaignId: string,
  ) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (action === "open") await itApi.openAudit(campaignId);
      if (action === "submit") await itApi.submitAudit(campaignId);
      if (action === "approve") await itApi.approveAudit(campaignId);
      if (action === "close") await itApi.closeAudit(campaignId);
      setNotice(`Audit campaign ${action === "open" ? "opened" : action === "submit" ? "submitted for approval" : action === "approve" ? "approved" : "closed"}.`);
      await Promise.all([loadList(), loadDetail(campaignId)]);
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : `Could not ${action} audit campaign.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignVerifier(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !assignUserId.trim()) {
      setError("Verifier User ID is required.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.assignAudit(detail.id, {
        user_id: assignUserId.trim(),
        location_id: assignLocationId.trim() || undefined,
      });
      setNotice("Verifier assigned to audit items.");
      setAssignUserId("");
      setAssignLocationId("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Could not assign verifier.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyItem(e: React.FormEvent) {
    e.preventDefault();
    if (!verifyingItem || !detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await itApi.verifyAuditItem(verifyingItem.id, {
        result: verifyResult,
        found_location_id: foundLocationId.trim() || undefined,
        found_serial: foundSerial.trim() || undefined,
        condition: verifyCondition || undefined,
        note: verifyNote.trim() || undefined,
      });
      setNotice(
        `Item ${updated.asset_tag} recorded as ${formatLabel(updated.result)}.` +
          (updated.result === "serial_mismatch" || updated.result === "location_mismatch"
            ? " Discrepancy automatically flagged by server."
            : ""),
      );
      setVerifyingItem(null);
      setFoundLocationId("");
      setFoundSerial("");
      setVerifyCondition("");
      setVerifyNote("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Could not submit verification.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveItem(e: React.FormEvent) {
    e.preventDefault();
    if (!resolvingItem || !detail) return;
    if (resolutionText.trim().length < 5) {
      setError("Resolution note must be at least 5 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await itApi.resolveAuditItem(resolvingItem.id, resolutionText.trim());
      setNotice(`Discrepancy on ${resolvingItem.asset_tag} resolved.`);
      setResolvingItem(null);
      setResolutionText("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof ItApiError ? err.message : "Could not resolve discrepancy.");
    } finally {
      setBusy(false);
    }
  }

  const openCount = campaigns.filter((c) => c.status === "open").length;
  const submittedCount = campaigns.filter((c) => c.status === "submitted").length;
  const approvedCount = campaigns.filter((c) => c.status === "approved" || c.status === "closed").length;

  return (
    <div className="itm-stack">
      <PageHero
        title="Asset Audits & Physical Verification"
        subtitle="Plan campus inventory campaigns, assign verifiers by location, capture physical serial/location checks, resolve discrepancies, and enforce maker-checker audit sign-off."
        actions={
          <>
            <button type="button" className="itm-btn itm-btn-secondary" onClick={() => void loadList()} disabled={loading}>
              Refresh
            </button>
            {caps.canManageAudits ? (
              <button type="button" className="itm-btn itm-btn-gold" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ New Audit Campaign"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="itm-kpi-grid">
        <KpiCard label="Total Campaigns" value={campaigns.length} note="Visible in your duty scope" />
        <KpiCard label="Open Field Audits" value={openCount} accent="gold" note="Verifiers actively scanning" />
        <KpiCard label="Awaiting Approval" value={submittedCount} accent={submittedCount > 0 ? "danger" : "default"} note="Maker-checker sign-off required" />
        <KpiCard label="Approved / Closed" value={approvedCount} accent="success" note="Completed audit cycles" />
      </div>

      {showCreate && caps.canManageAudits ? (
        <GlassCard title="Create Audit Campaign (Draft)">
          <form className="itm-stack" onSubmit={(e) => void handleCreateCampaign(e)}>
            <div className="itm-form-grid">
              <label className="itm-field">
                <span>Campus ID (UUID) *</span>
                <input
                  className="itm-input"
                  value={campusId}
                  onChange={(e) => setCampusId(e.target.value)}
                  placeholder="e.g. campus UUID"
                  required
                />
              </label>
              <label className="itm-field">
                <span>Campaign Name *</span>
                <input
                  className="itm-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Term 2 Lab & Classroom Audit"
                  required
                />
              </label>
              <label className="itm-field">
                <span>Asset Type Scope (optional)</span>
                <select className="itm-select" value={scopeType} onChange={(e) => setScopeType(e.target.value)}>
                  <option value="">All Asset Types</option>
                  {IT_ASSET_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {formatLabel(t)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="itm-field">
                <span>Due Date (optional)</span>
                <input className="itm-input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
              </label>
            </div>
            <div className="itm-actions">
              <button type="submit" className="itm-btn itm-btn-primary" disabled={busy}>
                {busy ? "Creating…" : "Create Draft Campaign"}
              </button>
              <button type="button" className="itm-btn itm-btn-secondary" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title="Audit Campaigns"
        actions={
          <select
            className="itm-select"
            aria-label="Filter campaigns by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">All Statuses</option>
            {AUDIT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {formatLabel(s)}
              </option>
            ))}
          </select>
        }
      >
        {loading ? (
          <EmptyState message="Loading audit campaigns…" />
        ) : campaigns.length === 0 ? (
          <EmptyState message="No audit campaigns match this filter in your permitted scope." />
        ) : (
          <div className="itm-table-wrap">
            <table className="itm-table">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Campus</th>
                  <th>Scope</th>
                  <th>Due On</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={c.id} className={selectedId === c.id ? "itm-row-selected" : undefined}>
                    <td>
                      <strong>{c.name}</strong>
                    </td>
                    <td className="itm-mono">{formatShortId(c.campus_id)}</td>
                    <td>{c.scope_type ? formatLabel(c.scope_type) : "All Types"}</td>
                    <td className="itm-tabular">{c.due_on ?? "—"}</td>
                    <td>
                      <StatusPill status={c.status} />
                    </td>
                    <td className="itm-tabular">{formatDateTime(c.created_at)}</td>
                    <td>
                      <button
                        type="button"
                        className="itm-btn itm-btn-secondary itm-btn-sm"
                        onClick={() => setSelectedId(c.id)}
                      >
                        {selectedId === c.id ? "Viewing" : "Inspect"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {selectedId ? (
        <GlassCard
          title={detail ? `Campaign: ${detail.name}` : "Campaign Detail"}
          actions={
            detail ? (
              <div className="itm-actions">
                {detail.status === "draft" && caps.canManageAudits ? (
                  <button
                    type="button"
                    className="itm-btn itm-btn-primary itm-btn-sm"
                    disabled={busy}
                    onClick={() => void runLifecycleAction("open", detail.id)}
                  >
                    Open Campaign
                  </button>
                ) : null}
                {detail.status === "open" && caps.canManageAudits ? (
                  <button
                    type="button"
                    className="itm-btn itm-btn-gold itm-btn-sm"
                    disabled={busy}
                    onClick={() => void runLifecycleAction("submit", detail.id)}
                  >
                    Submit for Approval
                  </button>
                ) : null}
                {detail.status === "submitted" && caps.canApproveAudits ? (
                  <button
                    type="button"
                    className="itm-btn itm-btn-primary itm-btn-sm"
                    disabled={busy}
                    onClick={() => void runLifecycleAction("approve", detail.id)}
                  >
                    Approve (Maker-Checker)
                  </button>
                ) : null}
                {detail.status === "approved" && caps.canManageAudits ? (
                  <button
                    type="button"
                    className="itm-btn itm-btn-secondary itm-btn-sm"
                    disabled={busy}
                    onClick={() => void runLifecycleAction("close", detail.id)}
                  >
                    Close Campaign
                  </button>
                ) : null}
              </div>
            ) : null
          }
        >
          {detailLoading || !detail ? (
            <EmptyState message="Loading campaign items…" />
          ) : (
            <div className="itm-stack">
              <div className="itm-meta-row">
                <span>
                  Status: <StatusPill status={detail.status} />
                </span>
                <span>Campus: {formatShortId(detail.campus_id)}</span>
                <span>Scope: {detail.scope_type ? formatLabel(detail.scope_type) : "All Types"}</span>
                <span>Due: {detail.due_on ?? "No deadline"}</span>
              </div>

              {detail.status === "submitted" ? (
                <Banner
                  kind="info"
                  message="Separation of duties: the person who created this audit campaign cannot approve it. A second IT Admin or Campus IT Admin must sign off."
                />
              ) : null}

              {detail.summary && Object.keys(detail.summary).length > 0 ? (
                <div className="itm-kpi-grid">
                  {Object.entries(detail.summary).map(([k, count]) => (
                    <KpiCard
                      key={k}
                      label={formatLabel(k)}
                      value={count}
                      accent={
                        k === "verified"
                          ? "success"
                          : ["missing", "serial_mismatch", "location_mismatch", "condition_issue"].includes(k) &&
                              count > 0
                            ? "danger"
                            : "default"
                      }
                    />
                  ))}
                </div>
              ) : null}

              {detail.status === "open" && caps.canManageAudits ? (
                <form className="itm-subpanel" onSubmit={(e) => void handleAssignVerifier(e)}>
                  <h3 className="itm-subtitle">Assign Verifier</h3>
                  <div className="itm-form-grid">
                    <label className="itm-field">
                      <span>Verifier User ID (UUID) *</span>
                      <input
                        className="itm-input"
                        value={assignUserId}
                        onChange={(e) => setAssignUserId(e.target.value)}
                        placeholder="Staff / Auditor UUID"
                        required
                      />
                    </label>
                    <label className="itm-field">
                      <span>Location Filter (optional UUID)</span>
                      <input
                        className="itm-input"
                        value={assignLocationId}
                        onChange={(e) => setAssignLocationId(e.target.value)}
                        placeholder="Limit assignment to one room"
                      />
                    </label>
                  </div>
                  <button type="submit" className="itm-btn itm-btn-secondary itm-btn-sm" disabled={busy}>
                    Assign Items
                  </button>
                </form>
              ) : null}

              {verifyingItem ? (
                <form className="itm-subpanel" onSubmit={(e) => void handleVerifyItem(e)}>
                  <h3 className="itm-subtitle">Verify Asset: {verifyingItem.asset_tag}</h3>
                  <p className="itm-muted">
                    Enter the physically observed serial number and location. The server automatically detects serial or
                    location mismatches.
                  </p>
                  <div className="itm-form-grid">
                    <label className="itm-field">
                      <span>Observed Result *</span>
                      <select
                        className="itm-select"
                        value={verifyResult}
                        onChange={(e) =>
                          setVerifyResult(e.target.value as "verified" | "missing" | "condition_issue")
                        }
                      >
                        <option value="verified">Verified Present</option>
                        <option value="missing">Missing</option>
                        <option value="condition_issue">Condition Issue</option>
                      </select>
                    </label>
                    <label className="itm-field">
                      <span>Found Serial Number (optional)</span>
                      <input
                        className="itm-input"
                        value={foundSerial}
                        onChange={(e) => setFoundSerial(e.target.value)}
                        placeholder="Exact serial on device label"
                      />
                    </label>
                    <label className="itm-field">
                      <span>Found Location ID (optional UUID)</span>
                      <input
                        className="itm-input"
                        value={foundLocationId}
                        onChange={(e) => setFoundLocationId(e.target.value)}
                        placeholder="Room UUID where found"
                      />
                    </label>
                    <label className="itm-field">
                      <span>Observed Condition (optional)</span>
                      <select
                        className="itm-select"
                        value={verifyCondition}
                        onChange={(e) => setVerifyCondition(e.target.value)}
                      >
                        <option value="">Unchanged</option>
                        {IT_CONDITIONS.map((c) => (
                          <option key={c} value={c}>
                            {formatLabel(c)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="itm-field itm-field-full">
                      <span>Field Note (optional)</span>
                      <input
                        className="itm-input"
                        value={verifyNote}
                        onChange={(e) => setVerifyNote(e.target.value)}
                        placeholder="Physical observation or sticker condition"
                      />
                    </label>
                  </div>
                  <div className="itm-actions">
                    <button type="submit" className="itm-btn itm-btn-primary itm-btn-sm" disabled={busy}>
                      Save Verification
                    </button>
                    <button
                      type="button"
                      className="itm-btn itm-btn-secondary itm-btn-sm"
                      onClick={() => setVerifyingItem(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}

              {resolvingItem ? (
                <form className="itm-subpanel" onSubmit={(e) => void handleResolveItem(e)}>
                  <h3 className="itm-subtitle">Resolve Discrepancy: {resolvingItem.asset_tag}</h3>
                  <label className="itm-field">
                    <span>Resolution Explanation (5–300 chars) *</span>
                    <textarea
                      className="itm-textarea"
                      rows={2}
                      value={resolutionText}
                      onChange={(e) => setResolutionText(e.target.value)}
                      placeholder="Explain root cause and corrective action (e.g. relocated to Lab 2, ticket opened)…"
                      required
                    />
                  </label>
                  <div className="itm-actions">
                    <button type="submit" className="itm-btn itm-btn-primary itm-btn-sm" disabled={busy}>
                      Record Resolution
                    </button>
                    <button
                      type="button"
                      className="itm-btn itm-btn-secondary itm-btn-sm"
                      onClick={() => setResolvingItem(null)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : null}

              {!detail.items || detail.items.length === 0 ? (
                <EmptyState
                  message={
                    detail.status === "draft"
                      ? "Open this campaign to snapshot campus assets into verifiable audit items."
                      : "No audit items are assigned to your account in this campaign."
                  }
                />
              ) : (
                <div className="itm-table-wrap">
                  <table className="itm-table">
                    <thead>
                      <tr>
                        <th>Asset Tag</th>
                        <th>Result</th>
                        <th>Assigned Verifier</th>
                        <th>Expected Loc</th>
                        <th>Found Loc</th>
                        <th>Resolution</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.items.map((item) => {
                        const isDiscrepancy = [
                          "missing",
                          "serial_mismatch",
                          "location_mismatch",
                          "condition_issue",
                        ].includes(item.result);
                        return (
                          <tr key={item.id}>
                            <td className="itm-mono">
                              <strong>{item.asset_tag}</strong>
                            </td>
                            <td>
                              <StatusPill status={item.result} />
                            </td>
                            <td className="itm-mono">{formatShortId(item.assigned_to)}</td>
                            <td className="itm-mono">{formatShortId(item.expected_location_id)}</td>
                            <td className="itm-mono">{formatShortId(item.found_location_id)}</td>
                            <td>
                              {item.resolved ? (
                                <span className="itm-muted">{item.resolution ?? "Resolved"}</span>
                              ) : isDiscrepancy ? (
                                <StatusPill status="open" />
                              ) : (
                                "—"
                              )}
                            </td>
                            <td>
                              <div className="itm-actions">
                                {detail.status === "open" ? (
                                  <button
                                    type="button"
                                    className="itm-btn itm-btn-secondary itm-btn-sm"
                                    onClick={() => {
                                      setVerifyingItem(item);
                                      setVerifyResult("verified");
                                    }}
                                  >
                                    Verify
                                  </button>
                                ) : null}
                                {isDiscrepancy && !item.resolved && caps.canManageAudits ? (
                                  <button
                                    type="button"
                                    className="itm-btn itm-btn-gold itm-btn-sm"
                                    onClick={() => {
                                      setResolvingItem(item);
                                      setResolutionText("");
                                    }}
                                  >
                                    Resolve
                                  </button>
                                ) : null}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </GlassCard>
      ) : null}
    </div>
  );
}
