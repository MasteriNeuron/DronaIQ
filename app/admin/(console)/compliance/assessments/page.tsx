"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  makeCmpIdempotencyKey,
  type CmpAssessment,
  type CmpDuty,
  type CmpSchedule,
  type CmpTemplate,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

export default function AssessmentCampaignsPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [assessments, setAssessments] = useState<CmpAssessment[]>([]);
  const [templates, setTemplates] = useState<CmpTemplate[]>([]);
  const [schedules, setSchedules] = useState<CmpSchedule[]>([]);
  const [statusFilter, setStatusFilter] = useState("");

  // Create template
  const [tplName, setTplName] = useState("");
  const [tplKind, setTplKind] = useState<"self_assessment" | "internal_review" | "external_preparation">("self_assessment");
  const [tplVersionId, setTplVersionId] = useState("");

  // Create campaign
  const [showCreate, setShowCreate] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [title, setTitle] = useState("");
  const [campusId, setCampusId] = useState("");
  const [department, setDepartment] = useState("");
  const [dueOn, setDueOn] = useState("");

  // Compare two assessments
  const [compareA, setCompareA] = useState("");
  const [compareB, setCompareB] = useState("");
  const [compareResult, setCompareResult] = useState<Record<string, unknown> | null>(null);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const caps = deriveCmpCapabilities(duties);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, aList, tList, sList] = await Promise.all([
        cmpApi.myDuties().catch(() => [] as CmpDuty[]),
        cmpApi.assessments({ status: statusFilter || undefined }),
        cmpApi.templates().catch(() => [] as CmpTemplate[]),
        cmpApi.schedules().catch(() => [] as CmpSchedule[]),
      ]);
      setDuties(myDuties);
      setAssessments(aList);
      setTemplates(tList);
      setSchedules(sList);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load assessment campaigns.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!tplName.trim() || !tplVersionId.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.createTemplate({
        name: tplName.trim(),
        kind: tplKind,
        version_id: tplVersionId.trim(),
      });
      setNotice("Assessment template created.");
      setTplName("");
      setTplVersionId("");
      await loadAll();
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create assessment template.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (!templateId || !title.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const created = await cmpApi.createAssessment({
        template_id: templateId,
        title: title.trim(),
        campus_id: campusId.trim() || undefined,
        department: department.trim() || undefined,
        due_on: dueOn || undefined,
        idempotency_key: makeCmpIdempotencyKey("asm"),
      });
      setNotice(`Internal assessment campaign "${created.title}" created in Draft status.`);
      setShowCreate(false);
      setTitle("");
      await loadAll();
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create assessment campaign.");
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenAssessment(id: string) {
    setBusy(true);
    setError(null);
    try {
      await cmpApi.openAssessment(id);
      setNotice("Assessment campaign opened for criterion responses.");
      await loadAll();
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not open assessment.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCompare(e: React.FormEvent) {
    e.preventDefault();
    if (!compareA || !compareB) return;
    setBusy(true);
    setError(null);
    try {
      const res = await cmpApi.compareAssessments(compareA, compareB);
      setCompareResult(res);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not compare assessments.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cmp-stack">
      <PageHero
        title="Internal Assessment Campaigns & Schedules"
        subtitle="Manage reusable assessment templates, recurring schedules, and internal self-assessment campaigns across campuses and departments."
        actions={
          <>
            <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => void loadAll()} disabled={loading}>
              Refresh
            </button>
            {caps.canManageAssessments ? (
              <button type="button" className="cmp-btn cmp-btn-gold" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ New Campaign"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="cmp-kpi-grid">
        <KpiCard label="Total Campaigns" value={assessments.length} note="Internal self-assessments only" />
        <KpiCard label="Open / Active" value={assessments.filter((a) => a.status === "open").length} accent="gold" />
        <KpiCard label="Internally Approved" value={assessments.filter((a) => a.status === "approved").length} accent="success" note="accreditation_granted: false" />
        <KpiCard label="Active Schedules" value={schedules.filter((s) => s.active).length} note="Auto-generates drafts via sweep" />
      </div>

      {showCreate && caps.canManageAssessments ? (
        <GlassCard title="Launch Internal Assessment Campaign">
          <form className="cmp-stack" onSubmit={(e) => void handleCreateAssessment(e)}>
            <div className="cmp-form-grid">
              <label className="cmp-field">
                <span>Assessment Template *</span>
                <select className="cmp-select" value={templateId} onChange={(e) => setTemplateId(e.target.value)} required>
                  <option value="">Select template…</option>
                  {templates.filter((t) => t.status === "active").map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({formatLabel(t.kind)})
                    </option>
                  ))}
                </select>
              </label>
              <label className="cmp-field">
                <span>Campaign Title *</span>
                <input className="cmp-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. 2026–27 Annual Self-Assessment" required />
              </label>
              <label className="cmp-field">
                <span>Campus UUID (optional)</span>
                <input className="cmp-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Department (optional)</span>
                <input className="cmp-input" value={department} onChange={(e) => setDepartment(e.target.value)} />
              </label>
              <label className="cmp-field">
                <span>Due Date</span>
                <input className="cmp-input" type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
              </label>
            </div>
            <button type="submit" className="cmp-btn cmp-btn-primary" disabled={busy}>
              Create Draft Campaign
            </button>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title="Assessment Campaigns"
        actions={
          <select className="cmp-select" aria-label="Filter campaigns by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="draft">Draft</option>
            <option value="open">Open</option>
            <option value="completed">Completed</option>
            <option value="approved">Approved (Internal)</option>
            <option value="cancelled">Cancelled</option>
          </select>
        }
      >
        {loading ? (
          <EmptyState message="Loading assessment campaigns…" />
        ) : assessments.length === 0 ? (
          <EmptyState message="No assessment campaigns found in your scope." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Title</th>
                  <th>Campus / Dept</th>
                  <th>Internal Score</th>
                  <th>Due / Approved</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {assessments.map((a) => (
                  <tr key={a.id}>
                    <td className="cmp-mono">{a.assessment_no ?? formatShortId(a.id)}</td>
                    <td><strong>{a.title}</strong></td>
                    <td>{a.campus_id ? formatShortId(a.campus_id) : "School-wide"}{a.department ? ` · ${a.department}` : ""}</td>
                    <td className="cmp-tabular">
                      {a.score_pct !== null && a.score_pct !== undefined ? `${a.score_pct}% (Internal)` : "—"}
                    </td>
                    <td className="cmp-tabular">{a.approved_at ? formatDateTime(a.approved_at) : a.due_on ?? "—"}</td>
                    <td><StatusPill status={a.status} /></td>
                    <td>
                      <div className="cmp-actions">
                        <Link href={`/admin/compliance/assessment-workspace?id=${a.id}`} className="cmp-btn cmp-btn-primary cmp-btn-sm">
                          Workspace
                        </Link>
                        {a.status === "draft" && caps.canManageAssessments ? (
                          <button type="button" className="cmp-btn cmp-btn-gold cmp-btn-sm" disabled={busy} onClick={() => void handleOpenAssessment(a.id)}>
                            Open
                          </button>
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

      <div className="cmp-split">
        <GlassCard title="Assessment Templates">
          {caps.canManageFrameworks ? (
            <form className="cmp-subpanel" style={{ marginBottom: 12 }} onSubmit={(e) => void handleCreateTemplate(e)}>
              <div className="cmp-form-grid">
                <label className="cmp-field">
                  <span>Template Name *</span>
                  <input className="cmp-input" value={tplName} onChange={(e) => setTplName(e.target.value)} required />
                </label>
                <label className="cmp-field">
                  <span>Kind</span>
                  <select className="cmp-select" value={tplKind} onChange={(e) => setTplKind(e.target.value as "self_assessment" | "internal_review" | "external_preparation")}>
                    <option value="self_assessment">Self-Assessment</option>
                    <option value="internal_review">Internal Review</option>
                    <option value="external_preparation">External Preparation</option>
                  </select>
                </label>
                <label className="cmp-field cmp-field-full">
                  <span>Published Framework Version UUID *</span>
                  <input className="cmp-input" value={tplVersionId} onChange={(e) => setTplVersionId(e.target.value)} required />
                </label>
              </div>
              <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>
                Create Template
              </button>
            </form>
          ) : null}
          {templates.length === 0 ? (
            <EmptyState message="No assessment templates configured." />
          ) : (
            <div className="cmp-table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Kind</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {templates.map((t) => (
                    <tr key={t.id}>
                      <td>{t.name}</td>
                      <td>{formatLabel(t.kind)}</td>
                      <td><StatusPill status={t.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </GlassCard>

        <GlassCard title="Compare Two Internal Assessments">
          <form className="cmp-stack" onSubmit={(e) => void handleCompare(e)}>
            <div className="cmp-form-grid">
              <label className="cmp-field">
                <span>Assessment A</span>
                <select className="cmp-select" value={compareA} onChange={(e) => setCompareA(e.target.value)}>
                  <option value="">Select…</option>
                  {assessments.map((a) => (
                    <option key={a.id} value={a.id}>{a.title}</option>
                  ))}
                </select>
              </label>
              <label className="cmp-field">
                <span>Assessment B</span>
                <select className="cmp-select" value={compareB} onChange={(e) => setCompareB(e.target.value)}>
                  <option value="">Select…</option>
                  {assessments.map((a) => (
                    <option key={a.id} value={a.id}>{a.title}</option>
                  ))}
                </select>
              </label>
            </div>
            <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy || !compareA || !compareB}>
              Compare
            </button>
          </form>
          {compareResult ? (
            <pre className="cmp-mono" style={{ marginTop: 12, whiteSpace: "pre-wrap" }}>
              {JSON.stringify(compareResult, null, 2)}
            </pre>
          ) : null}
        </GlassCard>
      </div>
    </div>
  );
}
