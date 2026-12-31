"use client";

import { useEffect, useMemo, useState } from "react";
import {
  recApi,
  type ApplicationRecord,
  type AssessmentRecord,
  type InterviewRecord,
  type TemplateRecord,
} from "../_lib/api";
import type { RecruitmentDirectory } from "../_lib/directory";
import { EmptyState, InlineBanner, KpiTile, ModalDialog, RecCard, StatusBadge } from "../_components/RecUI";

type TabId = "interviews" | "assessments" | "templates";

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
  }
  return [];
}

function toneFor(status: string): "emerald" | "amber" | "rose" | "sky" | "slate" {
  if (status === "completed" || status === "approved" || status === "scored") return "emerald";
  if (status === "scheduled" || status === "in_progress" || status === "assigned") return "sky";
  if (status === "cancelled" || status === "no_show") return "rose";
  if (status === "waived" || status === "draft") return "amber";
  return "slate";
}

export function InterviewsConsole({ directory }: { directory: RecruitmentDirectory }) {
  const [tab, setTab] = useState<TabId>("interviews");
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [interviews, setInterviews] = useState<InterviewRecord[]>([]);
  const [assessments, setAssessments] = useState<AssessmentRecord[]>([]);
  const [scorecardTemplates, setScorecardTemplates] = useState<TemplateRecord[]>([]);
  const [assessmentTemplates, setAssessmentTemplates] = useState<TemplateRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Schedule Interview Modal
  const [showSchedule, setShowSchedule] = useState(false);
  const [schedAppId, setSchedAppId] = useState("");
  const [schedTplId, setSchedTplId] = useState("");
  const [schedMode, setSchedMode] = useState<"in_person" | "video" | "phone" | "demo_lesson">("in_person");
  const [schedStartsAt, setSchedStartsAt] = useState(`${directory.todayYmd}T10:00:00+05:30`);
  const [schedEndsAt, setSchedEndsAt] = useState(`${directory.todayYmd}T11:00:00+05:30`);
  const [schedLocation, setSchedLocation] = useState("Principal Conference Room");
  const [schedPanelUserId, setSchedPanelUserId] = useState(directory.panelUsers[0]?.user_id ?? "");

  // Blind Panel View & Scorecard Modal
  const [scoringInterview, setScoringInterview] = useState<InterviewRecord | null>(null);
  const [panelViewData, setPanelViewData] = useState<Record<string, unknown> | null>(null);
  const [scoreJson, setScoreJson] = useState("subject_knowledge:8,communication:9");
  const [scoreRec, setScoreRec] = useState<"strong_yes" | "yes" | "no" | "strong_no">("yes");
  const [scoreComments, setScoreComments] = useState("");

  // Assign Assessment Modal
  const [showAssignAssess, setShowAssignAssess] = useState(false);
  const [assAppId, setAssAppId] = useState("");
  const [assTplId, setAssTplId] = useState("");

  // Create Scorecard Template Modal
  const [showCreateScTpl, setShowCreateScTpl] = useState(false);
  const [scTplCode, setScTplCode] = useState("SC-TEACH-01");
  const [scCriteriaLines, setScCriteriaLines] = useState(
    "subject_knowledge|Subject Knowledge|10\npedagogy|Teaching Methodology|10\ncommunication|Communication|10",
  );

  // Create Assessment Template Modal
  const [showCreateAsTpl, setShowCreateAsTpl] = useState(false);
  const [asTplCode, setAsTplCode] = useState("DEMO-LESSON-01");
  const [asTplKind, setAsTplKind] = useState<
    "written_test" | "subject_test" | "demo_lesson" | "typing_test" | "practical" | "psychometric"
  >("demo_lesson");
  const [asTplMax, setAsTplMax] = useState("50");
  const [asTplPass, setAsTplPass] = useState("35");

  useEffect(() => {
    let active = true;
    Promise.all([
      recApi.listApplications({ limit: 200 }).catch(() => []),
      recApi.list<InterviewRecord>("interviews").catch(() => ({ items: [] })),
      recApi.list<AssessmentRecord>("assessments").catch(() => ({ items: [] })),
      recApi.list<TemplateRecord>("scorecard_templates").catch(() => ({ items: [] })),
      recApi.list<TemplateRecord>("assessment_templates").catch(() => ({ items: [] })),
    ])
      .then(([appRes, intRes, assRes, scRes, asRes]) => {
        if (!active) return;
        setApplications(unwrapList<ApplicationRecord>(appRes));
        setInterviews(intRes.items ?? []);
        setAssessments(assRes.items ?? []);
        setScorecardTemplates(scRes.items ?? []);
        setAssessmentTemplates(asRes.items ?? []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load interviews & assessments");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const appMap = useMemo(() => {
    const map = new Map<string, ApplicationRecord>();
    for (const a of applications) map.set(a.application_id ?? a.id, a);
    return map;
  }, [applications]);

  const sortedInterviews = useMemo(
    () => [...interviews].sort((a, b) => a.starts_at.localeCompare(b.starts_at)),
    [interviews],
  );

  async function handleScheduleInterview(e: React.FormEvent) {
    e.preventDefault();
    if (!schedAppId || !schedTplId || !schedPanelUserId.trim()) {
      setError("Select an application, approved scorecard template, and at least one panelist.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recApi.scheduleInterview(schedAppId, {
        template_id: schedTplId,
        mode: schedMode,
        starts_at: schedStartsAt,
        ends_at: schedEndsAt,
        location_ref: schedLocation.trim() || null,
        panel: [{ user_id: schedPanelUserId.trim(), role: "lead" }],
      });
      setShowSchedule(false);
      setSuccess("Interview scheduled and panel assigned.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to schedule interview");
    } finally {
      setSubmitting(false);
    }
  }

  async function openScorecardModal(iv: InterviewRecord) {
    setScoringInterview(iv);
    setPanelViewData(null);
    try {
      const pv = await recApi.panelView(iv.id);
      setPanelViewData(pv);
    } catch {
      setPanelViewData(null);
    }
  }

  async function handleSubmitScorecard(e: React.FormEvent) {
    e.preventDefault();
    if (!scoringInterview) return;
    const scores: Record<string, number> = {};
    for (const part of scoreJson.split(",")) {
      const [k, v] = part.split(":");
      if (k?.trim() && v?.trim() && !Number.isNaN(Number(v.trim()))) {
        scores[k.trim()] = Number(v.trim());
      }
    }
    setSubmitting(true);
    setError(null);
    try {
      await recApi.submitScorecard(scoringInterview.id, {
        scores,
        recommendation: scoreRec,
        comments: scoreComments.trim() || null,
      });
      setScoringInterview(null);
      setScoreComments("");
      setSuccess("Immutable interview scorecard submitted.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to submit scorecard");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteInterview(id: string) {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.completeInterview(id);
      setSuccess("Interview marked completed.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to complete interview");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelInterview(id: string) {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.cancelInterview(id, {
        kind: "cancelled",
        reason: "Cancelled by recruitment coordinator",
      });
      setSuccess("Interview cancelled.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to cancel interview");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAssignAssessment(e: React.FormEvent) {
    e.preventDefault();
    if (!assAppId || !assTplId) {
      setError("Select an application and an approved assessment template.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recApi.assignAssessment(assAppId, { template_id: assTplId });
      setShowAssignAssess(false);
      setSuccess("Assessment assigned to candidate.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to assign assessment");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveScorecardTemplate(e: React.FormEvent) {
    e.preventDefault();
    const criteria = scCriteriaLines
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean)
      .map((line) => {
        const [key, title, max] = line.split("|");
        return {
          key: (key ?? "criterion").trim(),
          title: (title ?? key ?? "Criterion").trim(),
          max: Number(max) || 10,
        };
      });
    setSubmitting(true);
    setError(null);
    try {
      await recApi.saveScorecardTemplate({ code: scTplCode.trim().toUpperCase(), criteria });
      setShowCreateScTpl(false);
      setSuccess("Scorecard template saved (awaiting second-person approval).");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save scorecard template");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveAssessmentTemplate(e: React.FormEvent) {
    e.preventDefault();
    const maxScore = Number(asTplMax) || 50;
    const passScore = Number(asTplPass) || 35;
    setSubmitting(true);
    setError(null);
    try {
      await recApi.saveAssessmentTemplate({
        code: asTplCode.trim().toUpperCase(),
        kind: asTplKind,
        criteria: [{ key: "overall", title: "Overall Evaluation", max: maxScore }],
        max_score: maxScore,
        pass_score: passScore,
      });
      setShowCreateAsTpl(false);
      setSuccess("Assessment template saved (awaiting second-person approval).");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save assessment template");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleApproveTemplate(kind: "scorecard" | "assessment", id: string) {
    setSubmitting(true);
    setError(null);
    try {
      if (kind === "scorecard") {
        await recApi.approveScorecardTemplate(id);
        setSuccess("Scorecard template approved.");
      } else {
        await recApi.approveAssessmentTemplate(id);
        setSuccess("Assessment template approved.");
      }
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to approve template");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile
          label="Scheduled Interviews"
          value={interviews.filter((i) => i.status === "scheduled").length}
          hint="Upcoming calendar slots"
          tone="navy"
        />
        <KpiTile
          label="Completed Interviews"
          value={interviews.filter((i) => i.status === "completed").length}
          hint="Scorecards collected"
          tone="emerald"
        />
        <KpiTile label="Assessments" value={assessments.length} hint="Demo lessons & tests" tone="gold" />
        <KpiTile
          label="Approved Templates"
          value={
            scorecardTemplates.filter((t) => t.status === "approved").length +
            assessmentTemplates.filter((t) => t.status === "approved").length
          }
          hint="Scorecards & rubrics"
          tone="amber"
        />
      </div>

      <RecCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["interviews", `Interview Calendar (${interviews.length})`],
                ["assessments", `Assessments (${assessments.length})`],
                ["templates", `Rubric Templates (${scorecardTemplates.length + assessmentTemplates.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "rec-btn-primary" : "rec-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "interviews" && directory.canManage ? (
              <button type="button" onClick={() => setShowSchedule(true)} className="rec-btn-gold">
                + Schedule Interview
              </button>
            ) : null}
            {tab === "assessments" && directory.canManage ? (
              <button type="button" onClick={() => setShowAssignAssess(true)} className="rec-btn-gold">
                + Assign Assessment
              </button>
            ) : null}
            {tab === "templates" && directory.canManage ? (
              <>
                <button type="button" onClick={() => setShowCreateAsTpl(true)} className="rec-btn-ghost">
                  + Assessment Rubric
                </button>
                <button type="button" onClick={() => setShowCreateScTpl(true)} className="rec-btn-gold">
                  + Scorecard Template
                </button>
              </>
            ) : null}
          </div>
        </div>
      </RecCard>

      {tab === "interviews" ? (
        <RecCard className="p-5">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading interview calendar...</p>
          ) : sortedInterviews.length === 0 ? (
            <EmptyState
              title="No interviews scheduled"
              description="Schedule multi-panel in-person, video, or demo-lesson interviews for shortlisted candidates."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Schedule</th>
                    <th>Candidate</th>
                    <th>Mode &amp; Location</th>
                    <th>Status</th>
                    <th className="text-right">Panel &amp; Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedInterviews.map((iv) => {
                    const app = appMap.get(iv.application_id);
                    return (
                      <tr key={iv.id}>
                        <td>
                          <div className="font-mono text-xs font-bold text-[#0f1e3c]">
                            {iv.starts_at.slice(0, 10)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {iv.starts_at.slice(11, 16)} – {iv.ends_at.slice(11, 16)}
                          </div>
                        </td>
                        <td className="font-mono text-xs font-semibold">
                          {app?.candidate_code ?? iv.application_id.slice(0, 8)}
                        </td>
                        <td className="text-xs">
                          <span className="font-semibold capitalize">{iv.mode.replace("_", " ")}</span>
                          {iv.location_ref ? ` · ${iv.location_ref}` : ""}
                        </td>
                        <td>
                          <StatusBadge tone={toneFor(iv.status)}>{iv.status.replace("_", " ")}</StatusBadge>
                        </td>
                        <td className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {directory.canScoreInterviews ? (
                              <button
                                type="button"
                                onClick={() => openScorecardModal(iv)}
                                className="rec-btn-primary px-2.5 py-1 text-xs"
                              >
                                Panel View / Score
                              </button>
                            ) : null}
                            {iv.status === "scheduled" && directory.canManage ? (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleCompleteInterview(iv.id)}
                                  className="rec-btn-ghost px-2.5 py-1 text-xs"
                                >
                                  Complete
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleCancelInterview(iv.id)}
                                  className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"
                                >
                                  Cancel
                                </button>
                              </>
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
        </RecCard>
      ) : null}

      {tab === "assessments" ? (
        <RecCard className="p-5">
          {assessments.length === 0 ? (
            <EmptyState
              title="No assessments assigned"
              description="Assign demo lessons, written subject tests, or practical evaluations."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Application</th>
                    <th>Status</th>
                    <th>Score</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {assessments.map((a) => {
                    const app = appMap.get(a.application_id);
                    return (
                      <tr key={a.id}>
                        <td className="font-mono text-xs font-bold text-[#0f1e3c]">
                          {app?.candidate_code ?? a.application_id.slice(0, 8)}
                        </td>
                        <td>
                          <StatusBadge tone={toneFor(a.status)}>{a.status}</StatusBadge>
                        </td>
                        <td>{a.total_score ?? "—"}</td>
                        <td>
                          {a.passed == null ? (
                            "—"
                          ) : (
                            <StatusBadge tone={a.passed ? "emerald" : "rose"}>
                              {a.passed ? "Passed" : "Failed"}
                            </StatusBadge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {tab === "templates" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <RecCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Interview Scorecard Templates</h2>
            {scorecardTemplates.length === 0 ? (
              <EmptyState title="No scorecard templates" description="Create and approve structured interview rubrics." />
            ) : (
              <div className="space-y-2">
                {scorecardTemplates.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white p-3 text-sm">
                    <div>
                      <p className="font-mono text-xs font-bold text-[#0f1e3c]">{t.code}</p>
                      <p className="text-xs text-slate-500">{t.criteria?.length ?? 0} criteria</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={toneFor(t.status)}>{t.status}</StatusBadge>
                      {t.status === "draft" && directory.canApprove ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleApproveTemplate("scorecard", t.id)}
                          className="rec-btn-primary px-2.5 py-1 text-xs"
                        >
                          Approve
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </RecCard>

          <RecCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Assessment Rubrics</h2>
            {assessmentTemplates.length === 0 ? (
              <EmptyState title="No assessment templates" description="Create and approve demo-lesson or subject-test rubrics." />
            ) : (
              <div className="space-y-2">
                {assessmentTemplates.map((t) => (
                  <div key={t.id} className="flex items-center justify-between rounded-xl border border-slate-100 bg-white p-3 text-sm">
                    <div>
                      <p className="font-mono text-xs font-bold text-[#0f1e3c]">{t.code}</p>
                      <p className="text-xs text-slate-500">
                        {t.kind?.replace("_", " ")} · Pass {t.pass_score}/{t.max_score}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={toneFor(t.status)}>{t.status}</StatusBadge>
                      {t.status === "draft" && directory.canApprove ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => handleApproveTemplate("assessment", t.id)}
                          className="rec-btn-primary px-2.5 py-1 text-xs"
                        >
                          Approve
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </RecCard>
        </div>
      ) : null}

      {/* Schedule Interview Modal */}
      <ModalDialog open={showSchedule} title="Schedule Panel Interview" onClose={() => setShowSchedule(false)}>
        <form onSubmit={handleScheduleInterview} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Application *</label>
              <select className="rec-select" value={schedAppId} onChange={(e) => setSchedAppId(e.target.value)} required>
                <option value="">Select application...</option>
                {applications.map((a) => (
                  <option key={a.application_id ?? a.id} value={a.application_id ?? a.id}>
                    {a.candidate_code ?? a.candidate_id.slice(0, 8)} · {a.stage}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Approved Scorecard Template *</label>
              <select className="rec-select" value={schedTplId} onChange={(e) => setSchedTplId(e.target.value)} required>
                <option value="">Select template...</option>
                {scorecardTemplates.filter((t) => t.status === "approved").map((t) => (
                  <option key={t.id} value={t.id}>{t.code}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Mode</label>
              <select className="rec-select" value={schedMode} onChange={(e) => setSchedMode(e.target.value as typeof schedMode)}>
                <option value="in_person">In Person</option>
                <option value="demo_lesson">Demo Lesson</option>
                <option value="video">Video Call</option>
                <option value="phone">Phone</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Starts At (ISO)</label>
              <input className="rec-input" value={schedStartsAt} onChange={(e) => setSchedStartsAt(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Ends At (ISO)</label>
              <input className="rec-input" value={schedEndsAt} onChange={(e) => setSchedEndsAt(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Lead Panelist *</label>
              {directory.panelUsers.length > 0 ? (
                <select className="rec-select" value={schedPanelUserId} onChange={(e) => setSchedPanelUserId(e.target.value)} required>
                  {directory.panelUsers.map((u) => (
                    <option key={u.user_id} value={u.user_id}>{u.label}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="rec-input font-mono text-xs"
                  placeholder="Panelist User UUID"
                  value={schedPanelUserId}
                  onChange={(e) => setSchedPanelUserId(e.target.value)}
                  required
                />
              )}
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Location / Meeting Ref</label>
              <input className="rec-input" value={schedLocation} onChange={(e) => setSchedLocation(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowSchedule(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Schedule</button>
          </div>
        </form>
      </ModalDialog>

      {/* Blind Panel View & Scorecard Submission Modal */}
      <ModalDialog
        open={Boolean(scoringInterview)}
        title="Blind Panel View & Interview Scorecard"
        subtitle="Peer scorecards stay hidden under blind_scoring until your own immutable scorecard is submitted."
        onClose={() => setScoringInterview(null)}
      >
        <div className="space-y-4">
          {panelViewData ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
              <p className="font-bold text-[#0f1e3c]">Pseudonymous Candidate Context</p>
              <pre className="mt-1 max-h-36 overflow-auto text-[11px] text-slate-700">
                {JSON.stringify(panelViewData, null, 2)}
              </pre>
            </div>
          ) : null}
          <form onSubmit={handleSubmitScorecard} className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Criteria Scores (key:score, comma-separated)
              </label>
              <input className="rec-input font-mono text-xs" value={scoreJson} onChange={(e) => setScoreJson(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Recommendation</label>
              <select className="rec-select" value={scoreRec} onChange={(e) => setScoreRec(e.target.value as typeof scoreRec)}>
                <option value="strong_yes">Strong Yes</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
                <option value="strong_no">Strong No</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Evaluation Notes</label>
              <textarea className="rec-textarea" rows={3} value={scoreComments} onChange={(e) => setScoreComments(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setScoringInterview(null)} className="rec-btn-ghost">Close</button>
              <button type="submit" disabled={submitting} className="rec-btn-primary">Submit Immutable Scorecard</button>
            </div>
          </form>
        </div>
      </ModalDialog>

      {/* Assign Assessment Modal */}
      <ModalDialog open={showAssignAssess} title="Assign Candidate Assessment" onClose={() => setShowAssignAssess(false)}>
        <form onSubmit={handleAssignAssessment} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Application *</label>
            <select className="rec-select" value={assAppId} onChange={(e) => setAssAppId(e.target.value)} required>
              <option value="">Select application...</option>
              {applications.map((a) => (
                <option key={a.application_id ?? a.id} value={a.application_id ?? a.id}>
                  {a.candidate_code ?? a.candidate_id.slice(0, 8)} · {a.stage}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Approved Assessment Template *</label>
            <select className="rec-select" value={assTplId} onChange={(e) => setAssTplId(e.target.value)} required>
              <option value="">Select template...</option>
              {assessmentTemplates.filter((t) => t.status === "approved").map((t) => (
                <option key={t.id} value={t.id}>{t.code} ({t.kind})</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAssignAssess(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Assign</button>
          </div>
        </form>
      </ModalDialog>

      {/* Create Scorecard Template Modal */}
      <ModalDialog open={showCreateScTpl} title="Create Scorecard Template" onClose={() => setShowCreateScTpl(false)}>
        <form onSubmit={handleSaveScorecardTemplate} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Template Code *</label>
            <input className="rec-input" value={scTplCode} onChange={(e) => setScTplCode(e.target.value)} required />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Criteria (key|Title|max per line)</label>
            <textarea className="rec-textarea font-mono text-xs" rows={4} value={scCriteriaLines} onChange={(e) => setScCriteriaLines(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateScTpl(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Save Template</button>
          </div>
        </form>
      </ModalDialog>

      {/* Create Assessment Template Modal */}
      <ModalDialog open={showCreateAsTpl} title="Create Assessment Template" onClose={() => setShowCreateAsTpl(false)}>
        <form onSubmit={handleSaveAssessmentTemplate} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Code *</label>
              <input className="rec-input" value={asTplCode} onChange={(e) => setAsTplCode(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Kind</label>
              <select className="rec-select" value={asTplKind} onChange={(e) => setAsTplKind(e.target.value as typeof asTplKind)}>
                <option value="demo_lesson">Demo Lesson</option>
                <option value="subject_test">Subject Test</option>
                <option value="written_test">Written Test</option>
                <option value="practical">Practical</option>
                <option value="typing_test">Typing Test</option>
                <option value="psychometric">Psychometric</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Max Score</label>
              <input type="number" className="rec-input" value={asTplMax} onChange={(e) => setAsTplMax(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Pass Score</label>
              <input type="number" className="rec-input" value={asTplPass} onChange={(e) => setAsTplPass(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateAsTpl(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Save Rubric</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
