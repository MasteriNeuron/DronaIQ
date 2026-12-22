"use client";

import { useState } from "react";
import {
  Award,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Plus,
  Sparkles,
} from "lucide-react";
import type { AdmissionsDirectory, DirectoryBooking } from "../_lib/directory";
import {
  ASSESSMENT_KINDS,
  AdmissionsApiError,
  admFetch,
  canEnrollRole,
  formatDateTime,
  humanize,
  labelOf,
  validateMeritWeights,
} from "../_lib/api";
import {
  AdmAlert,
  AdmCard,
  AdmEmpty,
  AdmField,
  AdmModal,
  AdmTable,
  AdmTd,
  SegmentedTabs,
  StatusPill,
  m2BtnGhost,
  m2BtnGold,
  m2BtnPrimary,
  m2Input,
} from "./AdmissionsUI";

type TabId = "assessments" | "bookings" | "merit";

export function AssessmentsConsole({ role, directory }: { role: string; directory: AdmissionsDirectory }) {
  const canEnroll = canEnrollRole(role);
  const [tab, setTab] = useState<TabId>("assessments");
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create Assessment
  const [asSession, setAsSession] = useState(directory.sessions.find((s) => s.is_current)?.id ?? directory.sessions[0]?.id ?? "");
  const [asClass, setAsClass] = useState(directory.classes[0]?.id ?? "");
  const [asKind, setAsKind] = useState<(typeof ASSESSMENT_KINDS)[number]>("interview");
  const [asName, setAsName] = useState("");
  const [asMax, setAsMax] = useState(100);
  const [asPass, setAsPass] = useState(40);

  // Book applicant
  const [bkAssessment, setBkAssessment] = useState(directory.assessments[0]?.id ?? "");
  const [bkApp, setBkApp] = useState(directory.applications[0]?.id ?? "");
  const [bkWhen, setBkWhen] = useState(() => new Date(Date.now() + 86400_000 * 2).toISOString().slice(0, 16));
  const [bkVenue, setBkVenue] = useState("Main Campus · Room 102");

  // Score modal
  const [scoringBooking, setScoringBooking] = useState<DirectoryBooking | null>(null);
  const [scoreStatus, setScoreStatus] = useState<"completed" | "absent" | "cancelled">("completed");
  const [scoreMarks, setScoreMarks] = useState("");
  const [scoreRemarks, setScoreRemarks] = useState("");
  const [scoreReason, setScoreReason] = useState("");

  // Merit Policy
  const [mpSession, setMpSession] = useState(directory.sessions.find((s) => s.is_current)?.id ?? directory.sessions[0]?.id ?? "");
  const [mpClass, setMpClass] = useState(directory.classes[0]?.id ?? "");
  const [mpAssessmentId, setMpAssessmentId] = useState(directory.assessments[0]?.id ?? "");
  const [mpWeight, setMpWeight] = useState(100);
  const [mpMinTotal, setMpMinTotal] = useState(40);
  const [meritPreview, setMeritPreview] = useState<Record<string, unknown> | null>(null);

  async function handleSaveAssessment(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/assessments", {
        method: "PUT",
        body: JSON.stringify({
          session: asSession,
          class: asClass,
          kind: asKind,
          name: asName.trim(),
          max: Number(asMax),
          pass: Number(asPass),
        }),
      });
      setFeedback({ tone: "success", text: `Assessment "${asName.trim()}" saved. Refresh to see it in dropdowns.` });
      setAsName("");
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not save assessment." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBookApplicant(e: React.FormEvent) {
    e.preventDefault();
    if (!bkAssessment || !bkApp) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/v1/admissions-crm/assessments/${bkAssessment}/bookings`, {
        method: "POST",
        body: JSON.stringify({
          application: bkApp,
          when: new Date(bkWhen).toISOString(),
          venue: bkVenue.trim() || undefined,
        }),
      });
      setFeedback({ tone: "success", text: "Applicant scheduled for assessment/interview." });
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not book slot." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveScore(e: React.FormEvent) {
    e.preventDefault();
    if (!scoringBooking) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/v1/admissions-crm/bookings/${scoringBooking.id}/score`, {
        method: "POST",
        body: JSON.stringify({
          status: scoreStatus,
          marks: scoreStatus === "completed" && scoreMarks !== "" ? Number(scoreMarks) : undefined,
          remarks: scoreRemarks.trim() || undefined,
          reason: scoreReason.trim() || undefined,
        }),
      });
      setFeedback({ tone: "success", text: "Scorecard saved to immutable score log." });
      setScoringBooking(null);
      setScoreMarks("");
      setScoreRemarks("");
      setScoreReason("");
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not record score." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSavePolicy(e: React.FormEvent) {
    e.preventDefault();
    const wErr = validateMeritWeights([Number(mpWeight)]);
    if (wErr) {
      setFeedback({ tone: "error", text: wErr });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/merit-policies", {
        method: "PUT",
        body: JSON.stringify({
          session: mpSession,
          class: mpClass,
          criteria: {
            components: [{ assessment_id: mpAssessmentId, weight: Number(mpWeight) }],
            min_total: Number(mpMinTotal),
            tie_breakers: ["submitted_earlier", "application_no"],
          },
        }),
      });
      setFeedback({ tone: "success", text: "Draft merit policy saved. Publish via a second approver (maker-checker)." });
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not save merit policy." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <SegmentedTabs
        ariaLabel="Assessments and merit sections"
        value={tab}
        onChange={setTab}
        items={[
          { id: "assessments", label: "Tests & interviews", icon: <ClipboardList className="h-4 w-4" />, count: directory.assessments.length },
          { id: "bookings", label: "Schedule & scorecards", icon: <CalendarPlus className="h-4 w-4" />, count: directory.bookings.length },
          { id: "merit", label: "Merit policies & lists", icon: <Award className="h-4 w-4" />, count: directory.meritLists.length },
        ]}
      />

      {feedback ? (
        <AdmAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </AdmAlert>
      ) : null}

      {tab === "assessments" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <AdmCard title="Configured assessments & interviews" icon={<ClipboardList className="h-4 w-4" />}>
            {directory.assessments.length === 0 ? (
              <AdmEmpty title="No assessments configured yet" />
            ) : (
              <AdmTable head={["Name", "Kind", "Class", "Marks"]}>
                {directory.assessments.map((a) => (
                  <tr key={a.id}>
                    <AdmTd className="font-medium text-adm-navy">{a.name}</AdmTd>
                    <AdmTd className="capitalize text-xs text-slate-600">{humanize(a.kind)}</AdmTd>
                    <AdmTd className="text-xs text-slate-600">{labelOf(directory.classLabels, a.class_id)}</AdmTd>
                    <AdmTd className="tabular-nums text-xs text-slate-700">
                      {a.pass_marks ?? 0} / {a.max_marks}
                    </AdmTd>
                  </tr>
                ))}
              </AdmTable>
            )}
          </AdmCard>
          <AdmCard
            title="Create entrance test or interview"
            subtitle={canEnroll ? "Principal / admissions:enroll permission" : "Requires Principal role"}
            icon={<Plus className="h-4 w-4" />}
          >
            <form onSubmit={handleSaveAssessment} className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <AdmField label="Session">
                  <select disabled={!canEnroll} value={asSession} onChange={(e) => setAsSession(e.target.value)} className={m2Input} required>
                    {directory.sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </AdmField>
                <AdmField label="Class">
                  <select disabled={!canEnroll} value={asClass} onChange={(e) => setAsClass(e.target.value)} className={m2Input} required>
                    {directory.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </AdmField>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <AdmField label="Kind">
                  <select
                    disabled={!canEnroll}
                    value={asKind}
                    onChange={(e) => setAsKind(e.target.value as (typeof ASSESSMENT_KINDS)[number])}
                    className={m2Input}
                  >
                    {ASSESSMENT_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {humanize(k)}
                      </option>
                    ))}
                  </select>
                </AdmField>
                <AdmField label="Title">
                  <input
                    disabled={!canEnroll}
                    value={asName}
                    onChange={(e) => setAsName(e.target.value)}
                    placeholder="Parent & Child Interaction"
                    className={m2Input}
                    required
                  />
                </AdmField>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <AdmField label="Max marks">
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    disabled={!canEnroll}
                    value={asMax}
                    onChange={(e) => setAsMax(Number(e.target.value))}
                    className={m2Input}
                    required
                  />
                </AdmField>
                <AdmField label="Pass marks">
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    disabled={!canEnroll}
                    value={asPass}
                    onChange={(e) => setAsPass(Number(e.target.value))}
                    className={m2Input}
                  />
                </AdmField>
              </div>
              <button type="submit" disabled={!canEnroll || submitting} className={m2BtnPrimary}>
                Save assessment
              </button>
            </form>
          </AdmCard>
        </div>
      ) : null}

      {tab === "bookings" ? (
        <div className="space-y-6">
          <AdmCard title="Schedule an applicant" icon={<CalendarPlus className="h-4 w-4" />}>
            <form onSubmit={handleBookApplicant} className="grid gap-3 sm:grid-cols-4">
              <AdmField label="Assessment / Interview">
                <select value={bkAssessment} onChange={(e) => setBkAssessment(e.target.value)} className={m2Input} required>
                  <option value="">Select…</option>
                  {directory.assessments.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </AdmField>
              <AdmField label="Application">
                <select value={bkApp} onChange={(e) => setBkApp(e.target.value)} className={m2Input} required>
                  <option value="">Select…</option>
                  {directory.applications.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.application_no} · {a.applicant_name}
                    </option>
                  ))}
                </select>
              </AdmField>
              <AdmField label="Date & time">
                <input type="datetime-local" value={bkWhen} onChange={(e) => setBkWhen(e.target.value)} className={m2Input} required />
              </AdmField>
              <AdmField label="Venue">
                <input value={bkVenue} onChange={(e) => setBkVenue(e.target.value)} className={m2Input} />
              </AdmField>
              <div className="sm:col-span-4">
                <button type="submit" disabled={submitting} className={m2BtnPrimary}>
                  Book slot
                </button>
              </div>
            </form>
          </AdmCard>

          <AdmCard title="Scheduled slots & scorecards" icon={<CheckCircle2 className="h-4 w-4" />}>
            {directory.bookings.length === 0 ? (
              <AdmEmpty title="No assessment bookings scheduled yet" />
            ) : (
              <AdmTable head={["Application", "Scheduled At", "Venue", "Status", "Marks", ""]}>
                {directory.bookings.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/70">
                    <AdmTd className="font-medium text-adm-navy">{labelOf(directory.appLabels, b.application_id)}</AdmTd>
                    <AdmTd className="text-xs text-slate-600">{formatDateTime(b.scheduled_at)}</AdmTd>
                    <AdmTd className="text-xs text-slate-600">{b.venue ?? "—"}</AdmTd>
                    <AdmTd>
                      <StatusPill tone={b.status === "completed" ? "ok" : b.status === "scheduled" ? "warn" : "bad"}>
                        {b.status}
                      </StatusPill>
                    </AdmTd>
                    <AdmTd className="tabular-nums font-semibold text-adm-navy">{b.marks ?? "—"}</AdmTd>
                    <AdmTd className="text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setScoringBooking(b);
                          setScoreMarks(b.marks !== null ? String(b.marks) : "");
                          setScoreRemarks(b.remarks ?? "");
                        }}
                        className={m2BtnGold}
                      >
                        Record score
                      </button>
                    </AdmTd>
                  </tr>
                ))}
              </AdmTable>
            )}
          </AdmCard>
        </div>
      ) : null}

      {tab === "merit" ? (
        <div className="space-y-6">
          <div className="grid gap-6 lg:grid-cols-2">
            <AdmCard title="Merit policies" subtitle="Publish via maker-checker, then generate ranked lists" icon={<Award className="h-4 w-4" />}>
              {directory.meritPolicies.length === 0 ? (
                <AdmEmpty title="No merit policies created yet" />
              ) : (
                <AdmTable head={["Class", "Version", "Status", ""]}>
                  {directory.meritPolicies.map((p) => (
                    <tr key={p.id}>
                      <AdmTd className="font-medium text-adm-navy">{labelOf(directory.classLabels, p.class_id)}</AdmTd>
                      <AdmTd className="text-xs text-slate-600">v{p.version}</AdmTd>
                      <AdmTd>
                        <StatusPill tone={p.status === "published" ? "ok" : "warn"}>{p.status}</StatusPill>
                      </AdmTd>
                      <AdmTd className="text-right">
                        <div className="inline-flex gap-1.5">
                          {p.status === "draft" && canEnroll ? (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={async () => {
                                setSubmitting(true);
                                try {
                                  await admFetch(`/api/v1/admissions-crm/merit-policies/${p.id}/publish`, { method: "POST" });
                                  setFeedback({ tone: "success", text: "Merit policy published." });
                                } catch (err) {
                                  setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Publish failed." });
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              className={m2BtnGold}
                            >
                              Publish
                            </button>
                          ) : null}
                          {p.status === "published" ? (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={async () => {
                                setSubmitting(true);
                                try {
                                  await admFetch(`/api/v1/admissions-crm/merit-policies/${p.id}/generate`, { method: "POST" });
                                  setFeedback({ tone: "success", text: "Merit list generated." });
                                } catch (err) {
                                  setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Generate failed." });
                                } finally {
                                  setSubmitting(false);
                                }
                              }}
                              className={m2BtnPrimary}
                            >
                              <Sparkles className="h-3.5 w-3.5" />
                              Generate list
                            </button>
                          ) : null}
                        </div>
                      </AdmTd>
                    </tr>
                  ))}
                </AdmTable>
              )}
            </AdmCard>

            <AdmCard title="Draft merit policy" icon={<Plus className="h-4 w-4" />}>
              <form onSubmit={handleSavePolicy} className="space-y-3.5">
                <div className="grid gap-3 sm:grid-cols-2">
                  <AdmField label="Session">
                    <select disabled={!canEnroll} value={mpSession} onChange={(e) => setMpSession(e.target.value)} className={m2Input}>
                      {directory.sessions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </AdmField>
                  <AdmField label="Class">
                    <select disabled={!canEnroll} value={mpClass} onChange={(e) => setMpClass(e.target.value)} className={m2Input}>
                      {directory.classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </AdmField>
                </div>
                <AdmField label="Primary assessment component">
                  <select disabled={!canEnroll} value={mpAssessmentId} onChange={(e) => setMpAssessmentId(e.target.value)} className={m2Input} required>
                    <option value="">Select assessment…</option>
                    {directory.assessments.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </AdmField>
                <div className="grid gap-3 sm:grid-cols-2">
                  <AdmField label="Weight (%)">
                    <input type="number" disabled={!canEnroll} value={mpWeight} onChange={(e) => setMpWeight(Number(e.target.value))} className={m2Input} />
                  </AdmField>
                  <AdmField label="Minimum total score">
                    <input type="number" disabled={!canEnroll} value={mpMinTotal} onChange={(e) => setMpMinTotal(Number(e.target.value))} className={m2Input} />
                  </AdmField>
                </div>
                <button type="submit" disabled={!canEnroll || submitting || !mpAssessmentId} className={m2BtnPrimary}>
                  Save policy
                </button>
              </form>
            </AdmCard>
          </div>

          <AdmCard title="Generated merit lists" subtitle="Inspect rankings, freeze via Publish, and allocate open seats" icon={<Award className="h-4 w-4" />}>
            {directory.meritLists.length === 0 ? (
              <AdmEmpty title="No merit lists generated yet" />
            ) : (
              <AdmTable head={["List ID", "Status", "Generated At", ""]}>
                {directory.meritLists.map((ml) => (
                  <tr key={ml.id}>
                    <AdmTd className="font-mono text-xs text-adm-navy">{ml.id.slice(0, 12)}…</AdmTd>
                    <AdmTd>
                      <StatusPill tone={ml.status === "published" ? "ok" : "warn"}>{ml.status}</StatusPill>
                    </AdmTd>
                    <AdmTd className="text-xs text-slate-500">{formatDateTime(ml.created_at)}</AdmTd>
                    <AdmTd className="text-right">
                      <div className="inline-flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await admFetch<Record<string, unknown>>(`/api/v1/admissions-crm/merit-lists/${ml.id}`);
                              setMeritPreview(res);
                            } catch (err) {
                              setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not load merit list." });
                            }
                          }}
                          className={m2BtnGhost}
                        >
                          Inspect
                        </button>
                        {ml.status === "draft" && canEnroll ? (
                          <button
                            type="button"
                            onClick={async () => {
                              setSubmitting(true);
                              try {
                                await admFetch(`/api/v1/admissions-crm/merit-lists/${ml.id}/publish`, { method: "POST" });
                                setFeedback({ tone: "success", text: "Merit list published and frozen." });
                              } catch (err) {
                                setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Publish failed." });
                              } finally {
                                setSubmitting(false);
                              }
                            }}
                            className={m2BtnGold}
                          >
                            Publish
                          </button>
                        ) : null}
                        {ml.status === "published" && canEnroll ? (
                          <button
                            type="button"
                            onClick={async () => {
                              setSubmitting(true);
                              try {
                                await admFetch(`/api/v1/admissions-crm/merit-lists/${ml.id}/allocate`, {
                                  method: "POST",
                                  body: JSON.stringify({ category: "general" }),
                                });
                                setFeedback({ tone: "success", text: "Seat allocation completed for general category." });
                              } catch (err) {
                                setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Allocation failed." });
                              } finally {
                                setSubmitting(false);
                              }
                            }}
                            className={m2BtnPrimary}
                          >
                            Allocate seats
                          </button>
                        ) : null}
                      </div>
                    </AdmTd>
                  </tr>
                ))}
              </AdmTable>
            )}
            {meritPreview ? (
              <pre className="mt-4 max-h-60 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                {JSON.stringify(meritPreview, null, 2)}
              </pre>
            ) : null}
          </AdmCard>
        </div>
      ) : null}

      {/* Score Modal */}
      {scoringBooking ? (
        <AdmModal
          title="Record assessment score"
          subtitle="Scores are logged immutably; Principal corrections require a written reason."
          onClose={() => setScoringBooking(null)}
        >
          <form onSubmit={handleSaveScore} className="space-y-3.5">
            <AdmField label="Attendance / outcome">
              <select
                value={scoreStatus}
                onChange={(e) => setScoreStatus(e.target.value as "completed" | "absent" | "cancelled")}
                className={m2Input}
              >
                <option value="completed">Completed</option>
                <option value="absent">Absent</option>
                <option value="cancelled">Cancelled</option>
              </select>
            </AdmField>
            {scoreStatus === "completed" ? (
              <AdmField label="Marks">
                <input type="number" step="0.5" min={0} max={1000} value={scoreMarks} onChange={(e) => setScoreMarks(e.target.value)} className={m2Input} />
              </AdmField>
            ) : null}
            <AdmField label="Evaluator remarks (optional)">
              <textarea rows={2} value={scoreRemarks} onChange={(e) => setScoreRemarks(e.target.value)} className={m2Input} />
            </AdmField>
            <AdmField label="Correction reason (only if amending a previous score)">
              <input value={scoreReason} onChange={(e) => setScoreReason(e.target.value)} className={m2Input} />
            </AdmField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setScoringBooking(null)} className={m2BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m2BtnPrimary}>
                Save scorecard
              </button>
            </div>
          </form>
        </AdmModal>
      ) : null}
    </div>
  );
}
