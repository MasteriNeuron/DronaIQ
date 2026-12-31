"use client";

import { useCallback, useEffect, useState } from "react";
import { CampusSelect } from "@/components/admin/CampusSelect";
import {
  CMP_OBLIGATION_ALL_STATUSES,
  CMP_OBLIGATION_MANUAL_STATUSES,
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatLabel,
  formatShortId,
  makeCmpIdempotencyKey,
  type CmpDuty,
  type CmpObligation,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

export default function ComplianceRegisterPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [obligations, setObligations] = useState<CmpObligation[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState("");
  const [deptFilter, setDeptFilter] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CmpObligation | null>(null);

  // Create form
  const [showCreate, setShowCreate] = useState(false);
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("safety");
  const [authority, setAuthority] = useState("");
  const [level, setLevel] = useState<"school" | "trust" | "campus">("school");
  const [campusId, setCampusId] = useState("");
  const [department, setDepartment] = useState("");
  const [nextDueOn, setNextDueOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [renewalDueOn, setRenewalDueOn] = useState("");

  // Status update form (never offers expired/overdue — those are date-derived)
  const [newStatus, setNewStatus] = useState<(typeof CMP_OBLIGATION_MANUAL_STATUSES)[number]>("under_review");
  const [statusNote, setStatusNote] = useState("");

  // External submission milestone form (recorded manually, never sent by system)
  const [milestone, setMilestone] = useState("");
  const [milestoneDue, setMilestoneDue] = useState("");

  // Sign-off form
  const [signoffLevel, setSignoffLevel] = useState<"campus" | "school">("campus");
  const [signoffStatement, setSignoffStatement] = useState("");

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
        cmpApi.obligations({
          status: statusFilter || undefined,
          level: levelFilter || undefined,
          department: deptFilter.trim() || undefined,
        }),
      ]);
      setDuties(myDuties);
      setObligations(list);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load compliance register.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, levelFilter, deptFilter]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const ob = await cmpApi.obligation(id);
      setDetail(ob);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load obligation detail.");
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
    if (level === "campus" && !campusId.trim()) {
      setError("Campus-level obligations need a campus.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await cmpApi.createObligation({
        code: code.trim(),
        title: title.trim(),
        category: category.trim(),
        authority: authority.trim() || undefined,
        level,
        campus_id: level === "campus" ? campusId.trim() : undefined,
        department: department.trim() || undefined,
        next_due_on: nextDueOn || undefined,
        expires_on: expiresOn || undefined,
        renewal_due_on: renewalDueOn || undefined,
        idempotency_key: makeCmpIdempotencyKey("obl"),
      });
      setNotice(`Obligation "${created.code}" registered.`);
      setShowCreate(false);
      setCode("");
      setTitle("");
      await loadList();
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create obligation.");
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await cmpApi.setObligationStatus(detail.id, {
        to: newStatus,
        note: statusNote.trim() || undefined,
        expected_version: detail.version,
      });
      setNotice(`Obligation status updated to ${formatLabel(newStatus)}.`);
      setStatusNote("");
      await Promise.all([loadList(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not update obligation status.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddSubmission(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || !milestone.trim() || !milestoneDue) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.addSubmission(detail.id, {
        milestone: milestone.trim(),
        due_on: milestoneDue,
      });
      setNotice("Submission milestone recorded (manual tracking only; DronaIQ does not submit to external authorities).");
      setMilestone("");
      setMilestoneDue("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not record submission milestone.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignoff(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || signoffStatement.trim().length < 5) {
      setError("Sign-off statement must be at least 5 characters.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await cmpApi.signoff({
        ref_type: "obligation",
        ref_id: detail.id,
        level: signoffLevel,
        statement: signoffStatement.trim(),
        campus_id: detail.campus_id ?? undefined,
      });
      setNotice("Internal sign-off recorded.");
      setSignoffStatement("");
      await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not record sign-off.");
    } finally {
      setBusy(false);
    }
  }

  const overdueCount = obligations.filter((o) => (o.effective_status ?? o.status) === "overdue").length;
  const expiredCount = obligations.filter((o) => (o.effective_status ?? o.status) === "expired").length;
  const compliantCount = obligations.filter((o) => (o.effective_status ?? o.status) === "compliant").length;

  return (
    <div className="cmp-stack">
      <PageHero
        title="Compliance Register"
        subtitle="Track statutory, board, and institutional obligations with date-derived overdue/expired status, required evidence links, manual external submission milestones, and internal sign-offs."
        actions={
          <>
            <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => void loadList()} disabled={loading}>
              Refresh
            </button>
            {caps.canWriteObligations ? (
              <button type="button" className="cmp-btn cmp-btn-gold" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ New Obligation"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="cmp-kpi-grid">
        <KpiCard label="Total Obligations" value={obligations.length} />
        <KpiCard label="Internally Compliant" value={compliantCount} accent="success" note="Requires reviewed, approved, unexpired evidence" />
        <KpiCard label="Overdue (Derived)" value={overdueCount} accent={overdueCount > 0 ? "danger" : "default"} />
        <KpiCard label="Expired (Derived)" value={expiredCount} accent={expiredCount > 0 ? "danger" : "default"} />
      </div>

      {showCreate && caps.canWriteObligations ? (
        <GlassCard title="Register Compliance Obligation">
          <form className="cmp-stack" onSubmit={(e) => void handleCreate(e)}>
            <div className="cmp-form-grid">
              <label className="cmp-field">
                <span>Code *</span>
                <input className="cmp-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. FIRE-NOC-01" required />
              </label>
              <label className="cmp-field">
                <span>Title *</span>
                <input className="cmp-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
              </label>
              <label className="cmp-field">
                <span>Category *</span>
                <input className="cmp-input" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="safety, governance, finance…" required />
              </label>
              <label className="cmp-field">
                <span>Authority</span>
                <input className="cmp-input" value={authority} onChange={(e) => setAuthority(e.target.value)} placeholder="Regulatory or institutional authority" />
              </label>
              <label className="cmp-field">
                <span>Scope Level</span>
                <select className="cmp-select" value={level} onChange={(e) => setLevel(e.target.value as "school" | "trust" | "campus")}>
                  <option value="school">School</option>
                  <option value="trust">Trust</option>
                  <option value="campus">Campus</option>
                </select>
              </label>
              {level === "campus" ? (
                <label className="cmp-field">
                  <span>Campus *</span>
                  <CampusSelect className="cmp-input" value={campusId} onChange={setCampusId} required />
                </label>
              ) : null}
              <label className="cmp-field">
                <span>Department</span>
                <input className="cmp-input" value={department} onChange={(e) => setDepartment(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Next Due On</span>
                <input className="cmp-input" type="date" value={nextDueOn} onChange={(e) => setNextDueOn(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Expires On</span>
                <input className="cmp-input" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Renewal Due On</span>
                <input className="cmp-input" type="date" value={renewalDueOn} onChange={(e) => setRenewalDueOn(e.target.value)} />
              </label>
            </div>
            <button type="submit" className="cmp-btn cmp-btn-primary" disabled={busy}>
              Save Obligation
            </button>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title="Obligation Directory"
        actions={
          <div className="cmp-actions">
            <select className="cmp-select" aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              {CMP_OBLIGATION_ALL_STATUSES.map((s) => (
                <option key={s} value={s}>{formatLabel(s)}</option>
              ))}
            </select>
            <select className="cmp-select" aria-label="Filter by level" value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
              <option value="">All Levels</option>
              <option value="school">School</option>
              <option value="trust">Trust</option>
              <option value="campus">Campus</option>
            </select>
            <input
              className="cmp-input"
              aria-label="Filter by department"
              placeholder="Department"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
            />
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading obligations…" />
        ) : obligations.length === 0 ? (
          <EmptyState message="No obligations match your current filters." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Title</th>
                  <th>Authority / Category</th>
                  <th>Level / Dept</th>
                  <th>Next Due / Expiry</th>
                  <th>Effective Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {obligations.map((o) => (
                  <tr key={o.id} className={selectedId === o.id ? "cmp-row-selected" : undefined}>
                    <td className="cmp-mono"><strong>{o.code}</strong></td>
                    <td>{o.title}</td>
                    <td>{o.authority ?? "—"} · {formatLabel(o.category)}</td>
                    <td>{formatLabel(o.level)}{o.department ? ` · ${o.department}` : ""}</td>
                    <td className="cmp-tabular">{o.next_due_on ?? "—"} / {o.expires_on ?? "—"}</td>
                    <td><StatusPill status={o.effective_status ?? o.status} /></td>
                    <td>
                      <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setSelectedId(o.id)}>
                        {selectedId === o.id ? "Viewing" : "Inspect"}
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
        <GlassCard title={`Obligation Detail: ${detail.code} — ${detail.title}`}>
          <div className="cmp-stack">
            <div className="cmp-meta-row">
              <span>Effective Status: <StatusPill status={detail.effective_status ?? detail.status} /></span>
              <span>Owner: {formatShortId(detail.owner_user_id)}</span>
              <span>Campus: {detail.campus_id ? formatShortId(detail.campus_id) : "School / Trust"}</span>
              <span>Renewal Due: {detail.renewal_due_on ?? "—"}</span>
            </div>

            <div className="cmp-split">
              <form className="cmp-subpanel" onSubmit={(e) => void handleStatusChange(e)}>
                <h3 className="cmp-subtitle">Update Internal Status</h3>
                <p className="cmp-muted">
                  Expired and Overdue are derived automatically from dates. Setting Compliant requires approved,
                  unexpired evidence and a reviewer distinct from the preparer.
                </p>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Target Status</span>
                    <select className="cmp-select" value={newStatus} onChange={(e) => setNewStatus(e.target.value as (typeof CMP_OBLIGATION_MANUAL_STATUSES)[number])}>
                      {CMP_OBLIGATION_MANUAL_STATUSES.map((s) => (
                        <option key={s} value={s}>{formatLabel(s)}</option>
                      ))}
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Review Note (min 5 chars for decisions)</span>
                    <input className="cmp-input" value={statusNote} onChange={(e) => setStatusNote(e.target.value)} />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>
                  Update Status
                </button>
              </form>

              <form className="cmp-subpanel" onSubmit={(e) => void handleAddSubmission(e)}>
                <h3 className="cmp-subtitle">Record External Submission Milestone (Manual)</h3>
                <p className="cmp-muted">
                  Recorded by a person, not sent by the system. DronaIQ never transmits filings to any regulator.
                </p>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Milestone *</span>
                    <input className="cmp-input" value={milestone} onChange={(e) => setMilestone(e.target.value)} placeholder="e.g. Annual safety return" required />
                  </label>
                  <label className="cmp-field">
                    <span>Due Date *</span>
                    <input className="cmp-input" type="date" value={milestoneDue} onChange={(e) => setMilestoneDue(e.target.value)} required />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>
                  Add Milestone
                </button>
              </form>
            </div>

            {caps.canSignoff ? (
              <form className="cmp-subpanel" onSubmit={(e) => void handleSignoff(e)}>
                <h3 className="cmp-subtitle">Internal Sign-off</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Sign-off Level</span>
                    <select className="cmp-select" value={signoffLevel} onChange={(e) => setSignoffLevel(e.target.value as "campus" | "school")}>
                      <option value="campus">Campus</option>
                      <option value="school">School</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>Statement (min 5 chars) *</span>
                    <input className="cmp-input" value={signoffStatement} onChange={(e) => setSignoffStatement(e.target.value)} required />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-gold cmp-btn-sm" disabled={busy}>
                  Record Internal Sign-off
                </button>
              </form>
            ) : null}
          </div>
        </GlassCard>
      ) : null}
    </div>
  );
}
