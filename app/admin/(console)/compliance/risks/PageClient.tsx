"use client";

import { CampusSelect } from "@/components/admin/CampusSelect";
import { PersonSelect } from "@/components/admin/PersonSelect";
import { useCallback, useEffect, useState } from "react";
import {
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatLabel,
  formatShortId,
  makeCmpIdempotencyKey,
  type CmpDuty,
  type CmpRisk,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

export default function RiskRegisterPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [risks, setRisks] = useState<CmpRisk[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [catFilter, setCatFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CmpRisk | null>(null);

  // Create risk
  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("regulatory");
  const [ownerUserId, setOwnerUserId] = useState("");
  const [campusId, setCampusId] = useState("");
  const [likelihood, setLikelihood] = useState("3");
  const [impact, setImpact] = useState("4");
  const [resLikelihood, setResLikelihood] = useState("");
  const [resImpact, setResImpact] = useState("");
  const [mitigation, setMitigation] = useState("");
  const [reviewOn, setReviewOn] = useState("");

  // Decide risk (maker-checker)
  const [decision, setDecision] = useState<"accepted" | "closed">("accepted");
  const [decisionNote, setDecisionNote] = useState("");

  // Link to finding or obligation
  const [linkKind, setLinkKind] = useState<"finding_id" | "obligation_id">("finding_id");
  const [linkTargetId, setLinkTargetId] = useState("");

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
        cmpApi.risks({
          status: statusFilter || undefined,
          category: catFilter.trim() || undefined,
        }),
      ]);
      setDuties(myDuties);
      setRisks(list);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load risk register.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, catFilter]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const r = await cmpApi.risk(id);
      setDetail(r);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load risk detail.");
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
    if ((resLikelihood && !resImpact) || (!resLikelihood && resImpact)) {
      setError("Provide both residual likelihood and residual impact, or leave both blank.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await cmpApi.createRisk({
        title: title.trim(),
        category: category.trim(),
        owner_user_id: ownerUserId.trim(),
        campus_id: campusId.trim() || undefined,
        likelihood: Number(likelihood),
        impact: Number(impact),
        residual_likelihood: resLikelihood ? Number(resLikelihood) : undefined,
        residual_impact: resImpact ? Number(resImpact) : undefined,
        mitigation: mitigation.trim() || undefined,
        review_on: reviewOn || undefined,
        idempotency_key: makeCmpIdempotencyKey("rsk"),
      });
      setNotice(`Compliance risk "${created.title}" registered.`);
      setShowCreate(false);
      setTitle("");
      setMitigation("");
      await loadList();
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create risk.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDecide(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || decisionNote.trim().length < 5) {
      setError("Decision rationale must be at least 5 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await cmpApi.decideRisk(detail.id, {
        decision,
        note: decisionNote.trim(),
        expected_version: detail.version,
      });
      setNotice(`Risk marked ${formatLabel(decision)}.`);
      setDecisionNote("");
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not record risk decision.");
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
      await cmpApi.linkRisk(detail.id, { [linkKind]: linkTargetId.trim() });
      setNotice("Risk linked.");
      setLinkTargetId("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not link risk.");
    } finally {
      setBusy(false);
    }
  }

  const highCount = risks.filter((r) => (r.rating ?? r.likelihood * r.impact) >= 15 && r.status !== "closed").length;

  return (
    <div className="cmp-stack">
      <PageHero
        title="Compliance Risk Register"
        subtitle="Track institutional and campus compliance risks using backend likelihood × impact ratings, mitigation plans, residual risk scores, and maker-checker risk acceptance."
        actions={
          <>
            <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => void loadList()} disabled={loading}>
              Refresh
            </button>
            {caps.canWriteRisks ? (
              <button type="button" className="cmp-btn cmp-btn-gold" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ Register Risk"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="cmp-kpi-grid">
        <KpiCard label="Total Risks" value={risks.length} />
        <KpiCard label="High / Critical (≥15)" value={highCount} accent={highCount > 0 ? "danger" : "success"} />
        <KpiCard label="Open / Mitigating" value={risks.filter((r) => r.status === "open" || r.status === "mitigating").length} accent="gold" />
        <KpiCard label="Accepted / Closed" value={risks.filter((r) => r.status === "accepted" || r.status === "closed").length} accent="success" />
      </div>

      {showCreate && caps.canWriteRisks ? (
        <GlassCard title="Register Compliance Risk">
          <form className="cmp-stack" onSubmit={(e) => void handleCreate(e)}>
            <div className="cmp-form-grid">
              <label className="cmp-field">
                <span>Title *</span>
                <input className="cmp-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </label>
              <label className="cmp-field">
                <span>Category *</span>
                <input className="cmp-input" value={category} onChange={(e) => setCategory(e.target.value)} required />
              </label>
              <label className="cmp-field">
                <span>Owner Staff member *</span>
                <PersonSelect kind="staff" idField="user" className="cmp-input" value={ownerUserId} onChange={setOwnerUserId} required />
              </label>
              <label className="cmp-field">
                <span>Campus (optional)</span>
                <CampusSelect className="cmp-input" value={campusId} onChange={setCampusId} />
              </label>
              <label className="cmp-field">
                <span>Likelihood (1–5) *</span>
                <input className="cmp-input" type="number" min="1" max="5" value={likelihood} onChange={(e) => setLikelihood(e.target.value)} required />
              </label>
              <label className="cmp-field">
                <span>Impact (1–5) *</span>
                <input className="cmp-input" type="number" min="1" max="5" value={impact} onChange={(e) => setImpact(e.target.value)} required />
              </label>
              <label className="cmp-field">
                <span>Residual Likelihood (1–5, optional)</span>
                <input className="cmp-input" type="number" min="1" max="5" value={resLikelihood} onChange={(e) => setResLikelihood(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Residual Impact (1–5, optional)</span>
                <input className="cmp-input" type="number" min="1" max="5" value={resImpact} onChange={(e) => setResImpact(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Review Date</span>
                <input className="cmp-input" type="date" value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} />
              </label>
              <label className="cmp-field cmp-field-full">
                <span>Mitigation Plan</span>
                <textarea className="cmp-textarea" rows={2} value={mitigation} onChange={(e) => setMitigation(e.target.value)} />
              </label>
            </div>
            <button type="submit" className="cmp-btn cmp-btn-primary" disabled={busy}>Save Risk</button>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title="Risk Directory"
        actions={
          <div className="cmp-actions">
            <select className="cmp-select" aria-label="Filter risks by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="open">Open</option>
              <option value="mitigating">Mitigating</option>
              <option value="accepted">Accepted</option>
              <option value="closed">Closed</option>
            </select>
            <input className="cmp-input" placeholder="Filter by category" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} />
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading compliance risks…" />
        ) : risks.length === 0 ? (
          <EmptyState message="No compliance risks match your current filters." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Title</th>
                  <th>Category</th>
                  <th>Inherent (L×I)</th>
                  <th>Residual</th>
                  <th>Review Date</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {risks.map((r) => {
                  const rating = r.rating ?? r.likelihood * r.impact;
                  const resRating =
                    r.residual_rating ??
                    (r.residual_likelihood && r.residual_impact ? r.residual_likelihood * r.residual_impact : null);
                  return (
                    <tr key={r.id} className={selectedId === r.id ? "cmp-row-selected" : undefined}>
                      <td className="cmp-mono">{r.risk_no ?? formatShortId(r.id)}</td>
                      <td><strong>{r.title}</strong></td>
                      <td>{formatLabel(r.category)}</td>
                      <td className="cmp-tabular">
                        <strong>{rating}</strong> ({r.likelihood}×{r.impact}) {r.band ? <StatusPill status={r.band} /> : null}
                      </td>
                      <td className="cmp-tabular">{resRating !== null ? resRating : "—"}</td>
                      <td className="cmp-tabular">{r.review_on ?? "—"}</td>
                      <td><StatusPill status={r.status} /></td>
                      <td>
                        <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setSelectedId(r.id)}>
                          {selectedId === r.id ? "Viewing" : "Inspect"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {detail ? (
        <GlassCard title={`Risk Detail: ${detail.title}`}>
          <div className="cmp-stack">
            <div className="cmp-meta-row">
              <span>Status: <StatusPill status={detail.status} /></span>
              <span>Owner: {formatShortId(detail.owner_user_id)}</span>
              <span>Review Date: {detail.review_on ?? "—"}</span>
            </div>
            {detail.mitigation ? <p className="cmp-muted">Mitigation: {detail.mitigation}</p> : null}

            <div className="cmp-split">
              {caps.canDecideRisks ? (
                <form className="cmp-subpanel" onSubmit={(e) => void handleDecide(e)}>
                  <h3 className="cmp-subtitle">Maker-Checker Risk Decision</h3>
                  <p className="cmp-muted">
                    Only a Signatory or Compliance Admin who is neither the owner nor creator can accept or close a risk.
                    Acceptance requires residual likelihood and impact to be recorded first.
                  </p>
                  <div className="cmp-form-grid">
                    <label className="cmp-field">
                      <span>Decision</span>
                      <select className="cmp-select" value={decision} onChange={(e) => setDecision(e.target.value as "accepted" | "closed")}>
                        <option value="accepted">Accept Residual Risk</option>
                        <option value="closed">Close Risk</option>
                      </select>
                    </label>
                    <label className="cmp-field">
                      <span>Rationale (min 5 chars) *</span>
                      <input className="cmp-input" value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} required />
                    </label>
                  </div>
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>Record Decision</button>
                </form>
              ) : null}

              <form className="cmp-subpanel" onSubmit={(e) => void handleLink(e)}>
                <h3 className="cmp-subtitle">Link to Finding or Obligation</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Target Type</span>
                    <select className="cmp-select" value={linkKind} onChange={(e) => setLinkKind(e.target.value as "finding_id" | "obligation_id")}>
                      <option value="finding_id">Finding</option>
                      <option value="obligation_id">Compliance Obligation</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Target UUID *</span>
                    <input className="cmp-input" value={linkTargetId} onChange={(e) => setLinkTargetId(e.target.value)} required />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>Link</button>
              </form>
            </div>
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
