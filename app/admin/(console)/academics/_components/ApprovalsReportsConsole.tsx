"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  buildCsv,
  downloadCsvFile,
  formatShortDate,
  labelFor,
  m5Fetch,
  type AcademicAnalyticsData,
  type ExamTermRow,
  type GradingJobDetail,
  type GradingJobRow,
  type InterventionRow,
  type MisAcademicsSummary,
} from "../_lib/api";
import type { AcademicDirectory } from "../_lib/directory";
import { AcademicsSubNav } from "./AcademicsSubNav";
import {
  AcadAlert,
  AcadCard,
  AcadEmpty,
  AcadField,
  AcadHero,
  AcadModal,
  AcadPill,
  AcadSkeleton,
  AcadTable,
  AcadTd,
  m5BtnDanger,
  m5BtnGhost,
  m5BtnGold,
  m5BtnPrimary,
  m5Input,
} from "./AcademicsUI";

export function ApprovalsReportsConsole({
  directory,
}: {
  directory: AcademicDirectory;
}) {
  const [sessionId, setSessionId] = useState(directory.activeSessionId ?? "");
  const [interventions, setInterventions] = useState<InterventionRow[]>([]);
  const [gradingJobs, setGradingJobs] = useState<GradingJobRow[]>([]);
  const [terms, setTerms] = useState<ExamTermRow[]>([]);
  const [selectedTermId, setSelectedTermId] = useState("");
  const [misSummary, setMisSummary] = useState<MisAcademicsSummary | null>(null);
  const [analytics, setAnalytics] = useState<AcademicAnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);

  // Modals
  const [completeTarget, setCompleteTarget] = useState<InterventionRow | null>(null);
  const [outcomeSummary, setOutcomeSummary] = useState("");
  const [jobDetail, setJobDetail] = useState<GradingJobDetail | null>(null);
  const [reviewNote, setReviewNote] = useState("");

  const loadAll = useCallback(async (sid: string) => {
    setLoading(true);
    const qs = sid ? `?academic_session_id=${encodeURIComponent(sid)}` : "";
    const [intRes, grRes, termRes, anRes] = await Promise.all([
      m5Fetch<{ items: InterventionRow[] }>(`/api/v1/academic/interventions${qs}`),
      m5Fetch<{ items: GradingJobRow[] }>("/api/v1/academic/grading-jobs"),
      m5Fetch<{ items: ExamTermRow[] }>(`/api/v1/exams/terms${qs}`),
      m5Fetch<AcademicAnalyticsData>(`/api/v1/academic/analytics${qs}`),
    ]);
    setInterventions(intRes.ok ? intRes.data.items ?? [] : []);
    setGradingJobs(grRes.ok ? grRes.data.items ?? [] : []);
    const tList = termRes.ok ? termRes.data.items ?? [] : [];
    setTerms(tList);
    setSelectedTermId((prev) => (prev && tList.some((t) => t.id === prev) ? prev : tList[0]?.id ?? ""));
    setAnalytics(anRes.ok ? anRes.data : null);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads approval queues and report metadata
    void loadAll(sessionId);
  }, [sessionId, loadAll]);

  useEffect(() => {
    if (!selectedTermId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- resets MIS summary when no term selected
      setMisSummary(null);
      return;
    }
    let active = true;
    void m5Fetch<MisAcademicsSummary>(
      `/api/v1/mis/academics-summary?exam_term_id=${encodeURIComponent(selectedTermId)}`,
    ).then((r) => {
      if (!active) return;
      setMisSummary(r.ok ? r.data : null);
    });
    return () => {
      active = false;
    };
  }, [selectedTermId]);

  async function decideIntervention(id: string, action: "approve" | "dismiss") {
    setBusy(true);
    const res = await m5Fetch(`/api/v1/academic/interventions/${id}/${action}`, { method: "POST" });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({ tone: "ok", text: action === "approve" ? "Intervention approved." : "Intervention dismissed." });
    await loadAll(sessionId);
  }

  async function submitComplete(e: FormEvent) {
    e.preventDefault();
    if (!completeTarget) return;
    setBusy(true);
    const res = await m5Fetch<{ outcome?: string; delta?: number | null; gap_resolved?: boolean }>(
      `/api/v1/academic/interventions/${completeTarget.id}/complete`,
      {
        method: "POST",
        body: JSON.stringify(outcomeSummary.trim() ? { outcome_summary: outcomeSummary.trim() } : {}),
      },
    );
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setCompleteTarget(null);
    setOutcomeSummary("");
    setAlert({
      tone: "ok",
      text: `Intervention completed (outcome: ${res.data.outcome ?? "recorded"}${res.data.gap_resolved ? ", gap resolved" : ""}).`,
    });
    await loadAll(sessionId);
  }

  async function openGradingJob(id: string) {
    setBusy(true);
    const res = await m5Fetch<GradingJobDetail>(`/api/v1/academic/grading-jobs/${id}`);
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setReviewNote("");
    setJobDetail(res.data);
  }

  async function decideGradingJob(decision: "approve" | "reject") {
    if (!jobDetail) return;
    setBusy(true);
    const res = await m5Fetch(`/api/v1/academic/grading-jobs/${jobDetail.job.id}/approve`, {
      method: "POST",
      body: JSON.stringify({
        decision,
        edits: [],
        ...(reviewNote.trim() ? { review_note: reviewNote.trim() } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setJobDetail(null);
    setAlert({ tone: "ok", text: `Grading draft ${decision === "approve" ? "approved" : "rejected"}.` });
    await loadAll(sessionId);
  }

  function exportHeatmapCsv() {
    if (!analytics || analytics.heatmap.length === 0) return;
    const csv = buildCsv(
      ["Section", "Subject", "Average Mastery %", "Snapshots"],
      analytics.heatmap.map((h) => [h.section, h.subject, h.average_mastery_pct, h.snapshots]),
    );
    downloadCsvFile(`dronaiq-mastery-heatmap-${sessionId || "session"}.csv`, csv);
  }

  return (
    <div className="space-y-6">
      <AcadHero
        eyebrow="Module 5 · Approvals & Academic Exports"
        title="Principal Approvals, Interventions & Academic Reports"
        subtitle="Approve or dismiss system-recommended academic interventions, complete human-in-the-loop grading reviews, and export MIS academic performance reports."
        actions={
          <select
            aria-label="Academic session"
            className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-md"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
          >
            {directory.sessions.map((s) => (
              <option key={s.id} value={s.id} className="text-slate-900">{s.name}</option>
            ))}
          </select>
        }
      />

      <AcademicsSubNav />

      {alert ? <AcadAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Academic Interventions Approval Queue */}
      <AcadCard
        title={`Academic Interventions & Remediation Plans (${interventions.length})`}
        subtitle="System-drafted plans always wait for Principal, Academic Coordinator, or Teacher approval before taking effect"
      >
        {loading ? (
          <AcadSkeleton rows={4} />
        ) : interventions.length === 0 ? (
          <AcadEmpty
            icon={<ClipboardCheck className="h-5 w-5" />}
            title="No interventions in queue"
            description="Generate draft interventions from open learning gaps in Performance & Gaps to review and approve them here."
          />
        ) : (
          <AcadTable head={["Plan & Section", "Type", "Status", "Lift / Outcome", "Actions"]}>
            {interventions.map((iv) => (
              <tr key={iv.id} className="hover:bg-slate-50/70">
                <AcadTd>
                  <p className="font-semibold text-[#0B1B3B]">{iv.title}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {labelFor(directory.sectionLabels, iv.section_id)} · {iv.student_ids?.length ?? 0} students
                  </p>
                  <p className="mt-1 max-w-md text-xs text-slate-600">{iv.action_plan}</p>
                </AcadTd>
                <AcadTd>
                  <AcadPill tone={iv.recommended_by_system ? "gold" : "navy"}>
                    {iv.intervention_type.replace("_", " ")}
                  </AcadPill>
                </AcadTd>
                <AcadTd>
                  <AcadPill
                    tone={
                      iv.status === "completed" || iv.status === "approved"
                        ? "ok"
                        : iv.status === "recommended"
                          ? "warn"
                          : iv.status === "dismissed"
                            ? "bad"
                            : "neutral"
                    }
                  >
                    {iv.status}
                  </AcadPill>
                </AcadTd>
                <AcadTd className="text-xs">
                  {iv.baseline_mastery_pct != null ? `Base: ${iv.baseline_mastery_pct}%` : "—"}
                  {iv.post_mastery_pct != null ? ` → Post: ${iv.post_mastery_pct}%` : ""}
                  {iv.outcome_summary ? <p className="mt-0.5 text-slate-500">{iv.outcome_summary}</p> : null}
                </AcadTd>
                <AcadTd>
                  <div className="flex flex-wrap gap-1.5">
                    {iv.status === "recommended" ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => void decideIntervention(iv.id, "approve")} className={m5BtnPrimary}>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Approve
                        </button>
                        <button type="button" disabled={busy} onClick={() => void decideIntervention(iv.id, "dismiss")} className={m5BtnDanger}>
                          <XCircle className="h-3.5 w-3.5" />
                          Dismiss
                        </button>
                      </>
                    ) : null}
                    {iv.status === "approved" || iv.status === "in_progress" ? (
                      <button type="button" disabled={busy} onClick={() => setCompleteTarget(iv)} className={m5BtnGold}>
                        Complete & Measure
                      </button>
                    ) : null}
                  </div>
                </AcadTd>
              </tr>
            ))}
          </AcadTable>
        )}
      </AcadCard>

      {/* Human-in-the-Loop Grading Approvals */}
      <AcadCard
        title={`AI-Assisted Grading Review Queue (${gradingJobs.length})`}
        subtitle="Human-in-the-loop review: drafts never write marks without explicit teacher or coordinator sign-off"
      >
        {loading ? (
          <AcadSkeleton rows={3} />
        ) : gradingJobs.length === 0 ? (
          <AcadEmpty
            icon={<Sparkles className="h-5 w-5" />}
            title="No grading jobs pending review"
            description="Grading suggestions queued via /api/v1/academic/grading-jobs will appear here for inspection and sign-off."
          />
        ) : (
          <AcadTable head={["Section", "Provider", "Status", "Created", "Action"]}>
            {gradingJobs.map((j) => (
              <tr key={j.id}>
                <AcadTd className="font-semibold text-[#0B1B3B]">{labelFor(directory.sectionLabels, j.section_id)}</AcadTd>
                <AcadTd className="text-xs">{j.provider_name ?? "Standard"}</AcadTd>
                <AcadTd><AcadPill tone={j.status === "approved" ? "ok" : "gold"}>{j.status}</AcadPill></AcadTd>
                <AcadTd className="text-xs">{formatShortDate(j.created_at)}</AcadTd>
                <AcadTd>
                  <button type="button" onClick={() => void openGradingJob(j.id)} className={m5BtnGhost}>
                    Inspect & Decide
                  </button>
                </AcadTd>
              </tr>
            ))}
          </AcadTable>
        )}
      </AcadCard>

      {/* Academic Reports & Exports */}
      <AcadCard
        title="Academic Reports & Exports (MIS & Mastery)"
        subtitle="Download live CSV/JSON exports directly from /api/v1/mis/academics-summary and the session mastery heatmap"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {terms.length > 0 ? (
              <select
                aria-label="Exam term for MIS export"
                className={`${m5Input} w-auto py-1.5 text-xs`}
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
              >
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            ) : null}
            {selectedTermId ? (
              <a
                href={`/api/v1/mis/academics-summary?exam_term_id=${encodeURIComponent(selectedTermId)}&format=csv`}
                className={m5BtnPrimary}
              >
                <Download className="h-4 w-4" />
                Export MIS Term CSV
              </a>
            ) : null}
            <button
              type="button"
              onClick={exportHeatmapCsv}
              disabled={!analytics || analytics.heatmap.length === 0}
              className={m5BtnGhost}
            >
              <FileSpreadsheet className="h-4 w-4" />
              Export Mastery Heatmap CSV
            </button>
          </div>
        }
      >
        {!misSummary || !misSummary.by_section || misSummary.by_section.length === 0 ? (
          <AcadEmpty
            icon={<FileSpreadsheet className="h-5 w-5" />}
            title="No section-wise MIS summary rows yet"
            description="Select an exam term with published marks to preview section pass rates, averages, and compartments before downloading."
          />
        ) : (
          <AcadTable head={["Section", "Students", "Pass Rate", "Average %", "Compartments"]}>
            {misSummary.by_section.map((row) => (
              <tr key={`${row.class}-${row.section}`}>
                <AcadTd className="font-semibold text-[#0B1B3B]">{row.class} {row.section}</AcadTd>
                <AcadTd>{row.students}</AcadTd>
                <AcadTd className="font-mono font-semibold text-emerald-700">
                  {row.pass_rate_pct != null ? `${row.pass_rate_pct}%` : "—"}
                </AcadTd>
                <AcadTd className="font-mono">{row.average_pct != null ? `${row.average_pct}%` : "—"}</AcadTd>
                <AcadTd className="font-mono text-rose-700">{row.compartments}</AcadTd>
              </tr>
            ))}
          </AcadTable>
        )}
      </AcadCard>

      {/* Complete Intervention Modal */}
      {completeTarget ? (
        <AcadModal title="Complete Intervention & Measure Lift" onClose={() => setCompleteTarget(null)}>
          <form onSubmit={submitComplete} className="space-y-4">
            <p className="text-xs text-slate-600">
              Completing <strong>{completeTarget.title}</strong> evaluates post-intervention competency evidence and automatically resolves the linked gap when mastery reaches ≥ 60% with improvement.
            </p>
            <AcadField label="Outcome Summary (optional)">
              <textarea
                className={`${m5Input} min-h-[84px]`}
                value={outcomeSummary}
                onChange={(e) => setOutcomeSummary(e.target.value)}
                placeholder="e.g. Completed 3 small-group revision worksheets; students demonstrated confident recall."
              />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCompleteTarget(null)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Complete Intervention</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {/* Grading Job Inspection Modal */}
      {jobDetail ? (
        <AcadModal title="Inspect Grading Suggestions" onClose={() => setJobDetail(null)}>
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Status: <strong className="text-[#0B1B3B]">{jobDetail.job.status}</strong></span>
              <span>Suggestions: <strong>{jobDetail.suggestions.length}</strong></span>
            </div>
            {jobDetail.suggestions.length > 0 ? (
              <AcadTable head={["Question", "Suggested / Max", "Confidence", "Feedback"]}>
                {jobDetail.suggestions.map((s) => (
                  <tr key={s.id}>
                    <AcadTd className="font-mono text-xs font-semibold">{s.question_ref}</AcadTd>
                    <AcadTd className="font-mono">{s.suggested_marks} / {s.max_marks}</AcadTd>
                    <AcadTd>
                      <AcadPill tone={s.is_uncertain ? "warn" : "ok"}>
                        {s.confidence != null ? `${Math.round(s.confidence * 100)}%` : "—"}
                      </AcadPill>
                    </AcadTd>
                    <AcadTd className="text-xs">{s.suggested_feedback ?? "—"}</AcadTd>
                  </tr>
                ))}
              </AcadTable>
            ) : (
              <p className="text-xs text-slate-500">No question suggestions attached to this job yet.</p>
            )}
            <AcadField label="Review Note (optional)">
              <textarea className={`${m5Input} min-h-[72px]`} value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" disabled={busy} onClick={() => void decideGradingJob("reject")} className={m5BtnDanger}>Reject Draft</button>
              <button type="button" disabled={busy} onClick={() => void decideGradingJob("approve")} className={m5BtnPrimary}>Approve Decision</button>
            </div>
          </div>
        </AcadModal>
      ) : null}
    </div>
  );
}
