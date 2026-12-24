"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CMP_CLASSIFICATIONS,
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  makeCmpIdempotencyKey,
  type CmpDuty,
  type CmpEvidence,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

const EVIDENCE_STATUSES = ["draft", "submitted", "approved", "rejected", "expired", "archived", "replaced"] as const;

export default function EvidenceRegisterPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [items, setItems] = useState<CmpEvidence[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [expiringDays, setExpiringDays] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CmpEvidence | null>(null);
  const [docMeta, setDocMeta] = useState<Record<string, unknown> | null>(null);

  // Create evidence form
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [classification, setClassification] = useState<(typeof CMP_CLASSIFICATIONS)[number]>("policy");
  const [department, setDepartment] = useState("");
  const [campusId, setCampusId] = useState("");
  const [sourceKind, setSourceKind] = useState<"m25_document" | "module_reference" | "manual_statement">("m25_document");
  const [documentId, setDocumentId] = useState("");
  const [sourceModule, setSourceModule] = useState<"M17" | "M23" | "M36">("M36");
  const [sourceRefType, setSourceRefType] = useState<"itm_asset" | "fixed_asset" | "vendor" | "fac_location" | "fac_request">("itm_asset");
  const [sourceRefId, setSourceRefId] = useState("");
  const [statement, setStatement] = useState("");
  const [provenance, setProvenance] = useState("");
  const [validFrom, setValidFrom] = useState("");
  const [validTo, setValidTo] = useState("");
  const [confidential, setConfidential] = useState(false);

  // Review form
  const [reviewDecision, setReviewDecision] = useState<"approved" | "rejected" | "returned">("approved");
  const [reviewReason, setReviewReason] = useState("");

  // Link form
  const [linkTargetKind, setLinkTargetKind] = useState<"standard_id" | "obligation_id" | "finding_id" | "action_id">("standard_id");
  const [linkTargetId, setLinkTargetId] = useState("");

  // Archive form
  const [archiveReason, setArchiveReason] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const caps = deriveCmpCapabilities(duties);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, list] = await Promise.all([
        cmpApi.myDuties().catch(() => [] as CmpDuty[]),
        cmpApi.evidenceList({
          status: statusFilter || undefined,
          classification: classFilter || undefined,
          expiring_within_days: expiringDays ? Number(expiringDays) : undefined,
        }),
      ]);
      setDuties(myDuties);
      setItems(list);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load evidence register.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, classFilter, expiringDays]);

  const loadDetail = useCallback(async (id: string) => {
    setDocMeta(null);
    try {
      const ev = await cmpApi.evidence(id);
      setDetail(ev);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load evidence details.");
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
      if (!selectedId) setDetail(null);
      else void loadDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadDetail]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await cmpApi.createEvidence({
        title: title.trim(),
        classification,
        department: department.trim() || undefined,
        campus_id: campusId.trim() || undefined,
        confidential,
        source_kind: sourceKind,
        document_id: sourceKind === "m25_document" ? documentId.trim() : undefined,
        source_module: sourceKind === "module_reference" ? sourceModule : undefined,
        source_ref_type: sourceKind === "module_reference" ? sourceRefType : undefined,
        source_ref_id: sourceKind === "module_reference" ? sourceRefId.trim() : undefined,
        statement: sourceKind === "manual_statement" ? statement.trim() : undefined,
        provenance: provenance.trim(),
        valid_from: validFrom || undefined,
        valid_to: validTo || undefined,
        idempotency_key: makeCmpIdempotencyKey("ev"),
      });
      setNotice(`Evidence "${created.title}" created in Draft status. Submit for independent review before it counts toward compliance.`);
      setShowCreate(false);
      setTitle("");
      setProvenance("");
      setDocumentId("");
      setStatement("");
      await loadList();
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create evidence record.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitEvidence() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.submitEvidence(detail.id, detail.version);
      setNotice("Evidence submitted for independent internal review (not yet approved).");
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not submit evidence.");
    } finally {
      setBusy(false);
    }
  }

  async function handleReview(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || reviewReason.trim().length < 5) {
      setError("Review reason must be at least 5 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await cmpApi.reviewEvidence(detail.id, {
        decision: reviewDecision,
        reason: reviewReason.trim(),
        expected_version: detail.version,
      });
      setNotice(`Evidence marked ${formatLabel(reviewDecision)} (Evidence reviewed internally).`);
      setReviewReason("");
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not record review decision.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLink(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !linkTargetId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.linkEvidence(detail.id, { [linkTargetKind]: linkTargetId.trim() });
      setNotice("Evidence linked.");
      setLinkTargetId("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not link evidence.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveDocument() {
    if (!detail) return;
    setBusy(true);
    setError(null);
    try {
      const meta = await cmpApi.evidenceDocument(detail.id);
      setDocMeta(meta);
      setNotice("M25 document reference resolved (access logged by M37; M25 enforces file permissions).");
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not resolve M25 document.");
    } finally {
      setBusy(false);
    }
  }

  async function handleArchive(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || archiveReason.trim().length < 5) {
      setError("Archive reason must be at least 5 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await cmpApi.archiveEvidence(detail.id, archiveReason.trim());
      setNotice("Evidence archived.");
      setArchiveReason("");
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not archive evidence.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cmp-stack">
      <PageHero
        title="Evidence Register"
        subtitle="Manage M25 document references, validated M17/M23/M36 module references, and manual statements with version history, validity dates, and independent maker-checker review."
        actions={
          <>
            <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => void loadList()} disabled={loading}>
              Refresh
            </button>
            {caps.canWriteEvidence ? (
              <button type="button" className="cmp-btn cmp-btn-gold" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ Register Evidence"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <Banner
        kind="warn"
        message="An uploaded M25 document is never automatically verified evidence. Every version must be submitted and approved by an independent reviewer (not the owner or submitter). M34 safeguarding/special-education records are excluded."
      />

      <div className="cmp-kpi-grid">
        <KpiCard label="Total Evidence" value={items.length} />
        <KpiCard label="Awaiting Review (Submitted)" value={items.filter((i) => i.status === "submitted").length} accent="gold" />
        <KpiCard label="Internally Approved" value={items.filter((i) => i.status === "approved").length} accent="success" />
        <KpiCard label="Expired / Rejected" value={items.filter((i) => i.status === "expired" || i.status === "rejected").length} accent="danger" />
      </div>

      {showCreate && caps.canWriteEvidence ? (
        <GlassCard title="Register Evidence Item (Draft)">
          <form className="cmp-stack" onSubmit={(e) => void handleCreate(e)}>
            <div className="cmp-form-grid">
              <label className="cmp-field">
                <span>Title *</span>
                <input className="cmp-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </label>
              <label className="cmp-field">
                <span>Classification</span>
                <select className="cmp-select" value={classification} onChange={(e) => setClassification(e.target.value as (typeof CMP_CLASSIFICATIONS)[number])}>
                  {CMP_CLASSIFICATIONS.map((c) => (
                    <option key={c} value={c}>{formatLabel(c)}</option>
                  ))}
                </select>
              </label>
              <label className="cmp-field">
                <span>Source Kind *</span>
                <select className="cmp-select" value={sourceKind} onChange={(e) => setSourceKind(e.target.value as "m25_document" | "module_reference" | "manual_statement")}>
                  <option value="m25_document">M25 Document Reference</option>
                  <option value="module_reference">Module Reference (M17 / M23 / M36)</option>
                  <option value="manual_statement">Manual Statement</option>
                </select>
              </label>
              <label className="cmp-field">
                <span>Provenance (Origin / Issuer) *</span>
                <input className="cmp-input" value={provenance} onChange={(e) => setProvenance(e.target.value)} placeholder="e.g. Municipal Fire Office certificate" required />
              </label>
              {sourceKind === "m25_document" ? (
                <label className="cmp-field">
                  <span>M25 Document UUID *</span>
                  <input className="cmp-input" value={documentId} onChange={(e) => setDocumentId(e.target.value)} required />
                </label>
              ) : null}
              {sourceKind === "module_reference" ? (
                <>
                  <label className="cmp-field">
                    <span>Source Module *</span>
                    <select className="cmp-select" value={sourceModule} onChange={(e) => setSourceModule(e.target.value as "M17" | "M23" | "M36")}>
                      <option value="M36">M36 — IT Assets</option>
                      <option value="M23">M23 — Facilities</option>
                      <option value="M17">M17 — Inventory / Procurement</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Reference Type *</span>
                    <select className="cmp-select" value={sourceRefType} onChange={(e) => setSourceRefType(e.target.value as "itm_asset" | "fixed_asset" | "vendor" | "fac_location" | "fac_request")}>
                      <option value="itm_asset">IT Asset (M36)</option>
                      <option value="fac_location">Facility Location (M23)</option>
                      <option value="fac_request">Facility Request (M23)</option>
                      <option value="fixed_asset">Fixed Asset (M17)</option>
                      <option value="vendor">Vendor (M17)</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Source Record UUID *</span>
                    <input className="cmp-input" value={sourceRefId} onChange={(e) => setSourceRefId(e.target.value)} required />
                  </label>
                </>
              ) : null}
              {sourceKind === "manual_statement" ? (
                <label className="cmp-field cmp-field-full">
                  <span>Manual Statement *</span>
                  <textarea className="cmp-textarea" rows={2} value={statement} onChange={(e) => setStatement(e.target.value)} required />
                </label>
              ) : null}
              <label className="cmp-field">
                <span>Department</span>
                <input className="cmp-input" value={department} onChange={(e) => setDepartment(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Campus UUID (optional)</span>
                <input className="cmp-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Valid From</span>
                <input className="cmp-input" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Valid To (Expiry)</span>
                <input className="cmp-input" type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} />
              </label>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} />
              Mark confidential (restricted to admins, coordinators, reviewers, auditors, and owner)
            </label>
            <button type="submit" className="cmp-btn cmp-btn-primary" disabled={busy}>
              Save Draft Evidence
            </button>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title="Evidence Directory"
        actions={
          <div className="cmp-actions">
            <select className="cmp-select" aria-label="Filter evidence by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              {EVIDENCE_STATUSES.map((s) => (
                <option key={s} value={s}>{formatLabel(s)}</option>
              ))}
            </select>
            <select className="cmp-select" aria-label="Filter evidence by classification" value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
              <option value="">All Classifications</option>
              {CMP_CLASSIFICATIONS.map((c) => (
                <option key={c} value={c}>{formatLabel(c)}</option>
              ))}
            </select>
            <input
              className="cmp-input"
              type="number"
              min="0"
              placeholder="Expiring within days"
              value={expiringDays}
              onChange={(e) => setExpiringDays(e.target.value)}
            />
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading evidence register…" />
        ) : items.length === 0 ? (
          <EmptyState message="No evidence items match your filters." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Title</th>
                  <th>Classification</th>
                  <th>Version</th>
                  <th>Validity</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((ev) => (
                  <tr key={ev.id} className={selectedId === ev.id ? "cmp-row-selected" : undefined}>
                    <td className="cmp-mono">{ev.evidence_no ?? formatShortId(ev.id)}</td>
                    <td>
                      <strong>{ev.title}</strong>
                      {ev.confidential ? <span className="cmp-pill cmp-pill-danger" style={{ marginLeft: 6 }}>Confidential</span> : null}
                    </td>
                    <td>{formatLabel(ev.classification)}</td>
                    <td className="cmp-tabular">v{ev.current_version ?? 1}</td>
                    <td className="cmp-tabular">{ev.valid_from ?? "—"} → {ev.valid_to ?? "No expiry"}</td>
                    <td><StatusPill status={ev.status} /></td>
                    <td>
                      <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setSelectedId(ev.id)}>
                        {selectedId === ev.id ? "Viewing" : "Inspect"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {detail ? (
        <GlassCard
          title={`Evidence Detail: ${detail.title}`}
          actions={
            <div className="cmp-actions">
              {detail.status === "draft" ? (
                <button type="button" className="cmp-btn cmp-btn-gold cmp-btn-sm" disabled={busy} onClick={() => void handleSubmitEvidence()}>
                  Submit for Review
                </button>
              ) : null}
              <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy} onClick={() => void handleResolveDocument()}>
                Resolve M25 Document (Logged)
              </button>
            </div>
          }
        >
          <div className="cmp-stack">
            <div className="cmp-meta-row">
              <span>Status: <StatusPill status={detail.status} /></span>
              <span>Owner: {formatShortId(detail.owner_user_id)}</span>
              <span>Department: {detail.department ?? "—"}</span>
              <span>Current Version: v{detail.current_version ?? 1}</span>
            </div>

            {docMeta ? (
              <pre className="cmp-mono" style={{ whiteSpace: "pre-wrap" }}>
                {JSON.stringify(docMeta, null, 2)}
              </pre>
            ) : null}

            <div className="cmp-split">
              {detail.status === "submitted" && caps.canReviewEvidence ? (
                <form className="cmp-subpanel" onSubmit={(e) => void handleReview(e)}>
                  <h3 className="cmp-subtitle">Independent Evidence Review</h3>
                  <p className="cmp-muted">
                    Maker-checker: the reviewer cannot be the evidence owner or submitter. A rejection or return requires
                    a new version before resubmission.
                  </p>
                  <div className="cmp-form-grid">
                    <label className="cmp-field">
                      <span>Decision</span>
                      <select className="cmp-select" value={reviewDecision} onChange={(e) => setReviewDecision(e.target.value as "approved" | "rejected" | "returned")}>
                        <option value="approved">Approve (Internally Reviewed)</option>
                        <option value="returned">Return for Revision</option>
                        <option value="rejected">Reject</option>
                      </select>
                    </label>
                    <label className="cmp-field">
                      <span>Reason (min 5 chars) *</span>
                      <input className="cmp-input" value={reviewReason} onChange={(e) => setReviewReason(e.target.value)} required />
                    </label>
                  </div>
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>
                    Record Review Decision
                  </button>
                </form>
              ) : null}

              <form className="cmp-subpanel" onSubmit={(e) => void handleLink(e)}>
                <h3 className="cmp-subtitle">Link Evidence to Standard / Obligation / Finding / Action</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Target Type</span>
                    <select className="cmp-select" value={linkTargetKind} onChange={(e) => setLinkTargetKind(e.target.value as "standard_id" | "obligation_id" | "finding_id" | "action_id")}>
                      <option value="standard_id">Framework Standard / Criterion</option>
                      <option value="obligation_id">Compliance Obligation</option>
                      <option value="finding_id">Finding</option>
                      <option value="action_id">Corrective Action</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Target UUID *</span>
                    <input className="cmp-input" value={linkTargetId} onChange={(e) => setLinkTargetId(e.target.value)} required />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>
                  Link Record
                </button>
              </form>
            </div>

            {(detail.reviews ?? []).length > 0 ? (
              <div>
                <h3 className="cmp-subtitle" style={{ marginBottom: 8 }}>Review History</h3>
                <div className="cmp-table-wrap">
                  <table className="cmp-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Decision</th>
                        <th>Reason</th>
                        <th>Reviewer</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.reviews ?? []).map((r, i) => (
                        <tr key={r.id ?? i}>
                          <td className="cmp-tabular">{formatDateTime(r.created_at)}</td>
                          <td><StatusPill status={r.decision} /></td>
                          <td>{r.reason}</td>
                          <td className="cmp-mono">{formatShortId(r.reviewer_user_id)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {caps.canManageFrameworks && detail.status !== "archived" ? (
              <form className="cmp-subpanel" onSubmit={(e) => void handleArchive(e)}>
                <h3 className="cmp-subtitle">Archive Evidence</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field cmp-field-full">
                    <span>Archive Reason (min 5 chars) *</span>
                    <input className="cmp-input" value={archiveReason} onChange={(e) => setArchiveReason(e.target.value)} required />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-danger cmp-btn-sm" disabled={busy}>
                  Archive Evidence
                </button>
              </form>
            ) : null}
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
