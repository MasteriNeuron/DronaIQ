"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Eye,
  FileCheck2,
  GraduationCap,
  MessageSquarePlus,
  Plus,
  Sparkles,
} from "lucide-react";
import {
  formatShortDate,
  labelFor,
  m5Fetch,
  masteryBandColor,
  type AcademicAnalyticsData,
  type CompetencyDomain,
  type CompetencyItem,
  type EvidenceType,
  type LearningGapRow,
  type ReportCardRow,
  type StudentCompetenciesResponse,
  type StudentSummary,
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
  m5BtnGhost,
  m5BtnGold,
  m5BtnPrimary,
  m5Input,
} from "./AcademicsUI";

export function ProgressConsole({
  directory,
}: {
  directory: AcademicDirectory;
}) {
  const [sessionId, setSessionId] = useState(directory.activeSessionId ?? "");
  const [sectionId, setSectionId] = useState(directory.sections[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState("");
  const [analytics, setAnalytics] = useState<AcademicAnalyticsData | null>(null);
  const [gaps, setGaps] = useState<LearningGapRow[]>([]);
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [competencies, setCompetencies] = useState<CompetencyItem[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState("");
  const [studentView, setStudentView] = useState<StudentCompetenciesResponse | null>(null);
  const [reportCards, setReportCards] = useState<ReportCardRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);

  // Modals
  const [showEvModal, setShowEvModal] = useState(false);
  const [showObsModal, setShowObsModal] = useState(false);

  // Evidence form
  const [evCompId, setEvCompId] = useState("");
  const [evType, setEvType] = useState<EvidenceType>("teacher_observation");
  const [evScore, setEvScore] = useState("75");
  const [evNotes, setEvNotes] = useState("");

  // Observation form
  const [obsDomain, setObsDomain] = useState<CompetencyDomain>("academic");
  const [obsLevel, setObsLevel] = useState("Developing");
  const [obsText, setObsText] = useState("");

  const loadSectionData = useCallback(async (sid: string, secId: string, subId: string) => {
    setLoading(true);
    const anQs = new URLSearchParams();
    if (sid) anQs.set("academic_session_id", sid);
    if (secId) anQs.set("section_id", secId);
    if (subId) anQs.set("subject_id", subId);

    const [anRes, gapRes, stuRes, compRes] = await Promise.all([
      m5Fetch<AcademicAnalyticsData>(`/api/v1/academic/analytics?${anQs.toString()}`),
      secId
        ? m5Fetch<{ gaps: LearningGapRow[] }>(
            `/api/v1/academic/classes/${encodeURIComponent(secId)}/learning-gaps${sid ? `?academic_session_id=${encodeURIComponent(sid)}` : ""}`,
          )
        : Promise.resolve({ ok: false as const, error: "", status: 0 }),
      secId
        ? m5Fetch<{ items: StudentSummary[] }>(`/api/v1/students?section_id=${encodeURIComponent(secId)}&limit=100`)
        : m5Fetch<{ items: StudentSummary[] }>("/api/v1/students?limit=100"),
      m5Fetch<{ items: CompetencyItem[] }>("/api/v1/academic/competencies?limit=100"),
    ]);

    setAnalytics(anRes.ok ? anRes.data : null);
    setGaps(gapRes.ok ? gapRes.data.gaps ?? [] : []);
    const stuList = stuRes.ok ? stuRes.data.items ?? [] : [];
    setStudents(stuList);
    setCompetencies(compRes.ok ? compRes.data.items ?? [] : []);
    setSelectedStudentId((prev) => (prev && stuList.some((s) => s.id === prev) ? prev : stuList[0]?.id ?? ""));
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads section performance & gaps on filter change
    void loadSectionData(sessionId, sectionId, subjectId);
  }, [sessionId, sectionId, subjectId, loadSectionData]);

  const loadStudentProgress = useCallback(async (stuId: string, sid: string) => {
    if (!stuId) {
      setStudentView(null);
      setReportCards([]);
      return;
    }
    const [compRes, rcRes] = await Promise.all([
      m5Fetch<StudentCompetenciesResponse>(
        `/api/v1/academic/students/${encodeURIComponent(stuId)}/competencies${sid ? `?academic_session_id=${encodeURIComponent(sid)}` : ""}`,
      ),
      m5Fetch<{ items: ReportCardRow[] }>(`/api/v1/report-cards?student_id=${encodeURIComponent(stuId)}`),
    ]);
    setStudentView(compRes.ok ? compRes.data : null);
    setReportCards(rcRes.ok ? rcRes.data.items ?? [] : []);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads selected student progress history
    void loadStudentProgress(selectedStudentId, sessionId);
  }, [selectedStudentId, sessionId, loadStudentProgress]);

  async function draftInterventionFromGap(gapId: string) {
    if (!sectionId) return;
    setBusy(true);
    const res = await m5Fetch<{ drafts: unknown[] }>("/api/v1/academic/interventions", {
      method: "POST",
      body: JSON.stringify({
        section_id: sectionId,
        from_gap_id: gapId,
        ...(sessionId ? { academic_session_id: sessionId } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({
      tone: "ok",
      text: `Created ${res.data.drafts?.length ?? 1} draft intervention suggestion(s). Review & approve in Approvals & Reports.`,
    });
  }

  async function submitEvidence(e: FormEvent) {
    e.preventDefault();
    if (!sessionId || !sectionId || !selectedStudentId || !evCompId) {
      return setAlert({ tone: "bad", text: "Select session, section, student, and competency first." });
    }
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/evidence", {
      method: "POST",
      body: JSON.stringify({
        academic_session_id: sessionId,
        section_id: sectionId,
        student_id: selectedStudentId,
        competency_id: evCompId,
        evidence_type: evType,
        score_pct: Number(evScore),
        ...(evNotes.trim() ? { notes: evNotes.trim() } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowEvModal(false);
    setEvNotes("");
    setAlert({ tone: "ok", text: "Evidence recorded and mastery snapshot recalculated." });
    await Promise.all([
      loadSectionData(sessionId, sectionId, subjectId),
      loadStudentProgress(selectedStudentId, sessionId),
    ]);
  }

  async function submitObservation(e: FormEvent) {
    e.preventDefault();
    if (!sessionId || !sectionId || !selectedStudentId) {
      return setAlert({ tone: "bad", text: "Select session, section, and student first." });
    }
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/observations", {
      method: "POST",
      body: JSON.stringify({
        academic_session_id: sessionId,
        section_id: sectionId,
        student_id: selectedStudentId,
        domain: obsDomain,
        voice: "teacher",
        descriptor_level: obsLevel.trim(),
        observation_text: obsText.trim(),
        is_published_to_parent: false,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowObsModal(false);
    setObsText("");
    setAlert({ tone: "ok", text: "Holistic observation recorded (private until explicitly published)." });
    await loadStudentProgress(selectedStudentId, sessionId);
  }

  async function publishStudentSnapshots(publish: boolean) {
    if (!sessionId || !sectionId || !selectedStudentId) return;
    setBusy(true);
    const res = await m5Fetch("/api/v1/academic/publish", {
      method: "POST",
      body: JSON.stringify({
        kind: "snapshots",
        academic_session_id: sessionId,
        section_id: sectionId,
        student_id: selectedStudentId,
        publish,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({
      tone: "ok",
      text: publish ? "Student competency snapshots published to parent portal." : "Snapshots hidden from parent portal.",
    });
    await loadStudentProgress(selectedStudentId, sessionId);
  }

  return (
    <div className="space-y-6">
      <AcadHero
        eyebrow="Module 5 · Performance, Learning Gaps & Student History"
        title="Class Performance, Learning Gaps & Student Progress"
        subtitle="Inspect class-wise and subject-wise mastery heatmaps, detect prerequisite or concept gaps, generate draft interventions, and manage individual student competency history."
        actions={
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Session"
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white backdrop-blur-md"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
            >
              {directory.sessions.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">{s.name}</option>
              ))}
            </select>
            <select
              aria-label="Section"
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white backdrop-blur-md"
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
            >
              {directory.sections.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">{labelFor(directory.sectionLabels, s.id)}</option>
              ))}
            </select>
            <select
              aria-label="Subject filter"
              className="rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-medium text-white backdrop-blur-md"
              value={subjectId}
              onChange={(e) => setSubjectId(e.target.value)}
            >
              <option value="" className="text-slate-900">All subjects</option>
              {directory.subjects.map((sub) => (
                <option key={sub.id} value={sub.id} className="text-slate-900">{sub.name}</option>
              ))}
            </select>
          </div>
        }
      />

      <AcademicsSubNav />

      {alert ? <AcadAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Section Performance Heatmap + Learning Gaps */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-5">
          <AcadCard
            title="Class × Subject Mastery"
            subtitle="Average recency-weighted mastery for selected filters"
          >
            {loading ? (
              <AcadSkeleton rows={4} />
            ) : !analytics || analytics.heatmap.length === 0 ? (
              <AcadEmpty
                icon={<GraduationCap className="h-5 w-5" />}
                title="No mastery snapshots for this section"
                description="Record student evidence below to generate live mastery analytics."
              />
            ) : (
              <div className="space-y-2.5">
                {analytics.heatmap.map((cell) => {
                  const band = masteryBandColor(cell.average_mastery_pct);
                  return (
                    <div key={`${cell.section}-${cell.subject}`} className={`rounded-xl border p-3.5 ${band.bg}`}>
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-xs font-semibold text-[#0B1B3B]">{cell.subject}</p>
                          <p className="text-[11px] text-slate-600">{cell.section} · {cell.snapshots} snapshots</p>
                        </div>
                        <span className={`font-mono text-base font-bold ${band.text}`}>{cell.average_mastery_pct}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </AcadCard>
        </div>

        <div className="lg:col-span-7">
          <AcadCard
            title={`Active Learning Gaps (${gaps.length})`}
            subtitle="Educator-only gap detections with one-click draft intervention suggestions"
          >
            {loading ? (
              <AcadSkeleton rows={4} />
            ) : gaps.length === 0 ? (
              <AcadEmpty
                icon={<AlertTriangle className="h-5 w-5" />}
                title="No open learning gaps in this section"
                description="The engine automatically flags concept gaps, prerequisite gaps, and declining trends as evidence arrives."
              />
            ) : (
              <AcadTable head={["Scope / Student", "Competency", "Gap Type", "Severity", "Action"]}>
                {gaps.map((g) => (
                  <tr key={g.id} className="hover:bg-slate-50/70">
                    <AcadTd>
                      <p className="font-semibold text-[#0B1B3B]">
                        {g.scope === "section" ? `Whole section (${g.affected_student_count ?? 0})` : g.student_name ?? "Student"}
                      </p>
                      <p className="text-[11px] text-slate-500">Detected {formatShortDate(g.detected_at)}</p>
                    </AcadTd>
                    <AcadTd>
                      <p className="font-medium text-slate-800">{g.competency_title}</p>
                      {g.prerequisite_topic_title ? (
                        <p className="text-[11px] text-amber-700">Prereq: {g.prerequisite_topic_title}</p>
                      ) : null}
                    </AcadTd>
                    <AcadTd className="text-xs">{g.gap_type.replace("_", " ")}</AcadTd>
                    <AcadTd>
                      <AcadPill tone={g.severity === "priority" ? "bad" : g.severity === "moderate" ? "warn" : "gold"}>
                        {g.severity}
                      </AcadPill>
                    </AcadTd>
                    <AcadTd>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void draftInterventionFromGap(g.id)}
                        className={m5BtnGold}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Draft Plan
                      </button>
                    </AcadTd>
                  </tr>
                ))}
              </AcadTable>
            )}
          </AcadCard>
        </div>
      </div>

      {/* Student Academic Progress & History */}
      <AcadCard
        title="Student Academic Progress, Evidence & Holistic History"
        subtitle="Inspect explainable competency snapshots, recent evidence, observations, and published report cards"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Select student"
              className={`${m5Input} w-auto min-w-[210px] py-1.5 text-xs`}
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
            >
              {students.length === 0 ? <option value="">No students in section</option> : null}
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.full_name} {st.admission_no ? `(${st.admission_no})` : ""}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => setShowEvModal(true)} disabled={!selectedStudentId} className={m5BtnPrimary}>
              <Plus className="h-4 w-4" />
              Record Evidence
            </button>
            <button type="button" onClick={() => setShowObsModal(true)} disabled={!selectedStudentId} className={m5BtnGhost}>
              <MessageSquarePlus className="h-4 w-4" />
              Add Observation
            </button>
            <button type="button" onClick={() => void publishStudentSnapshots(true)} disabled={!selectedStudentId || busy} className={m5BtnGhost}>
              <Eye className="h-4 w-4" />
              Publish to Parent
            </button>
          </div>
        }
      >
        {!selectedStudentId || !studentView ? (
          <AcadEmpty
            icon={<GraduationCap className="h-5 w-5" />}
            title="Select a student to view progress"
            description="Choose an enrolled student from the dropdown above to review their competencies, evidence, and report cards."
          />
        ) : (
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-7">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Competency Snapshots ({studentView.competencies.length})
              </p>
              {studentView.competencies.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  No competency snapshots yet for {studentView.student.full_name}. Record evidence to compute mastery.
                </p>
              ) : (
                <AcadTable head={["Competency", "Mastery", "Confidence", "Parent Visibility"]}>
                  {studentView.competencies.map((c) => {
                    const band = masteryBandColor(c.mastery_pct);
                    return (
                      <tr key={c.competency_id}>
                        <AcadTd>
                          <p className="font-semibold text-[#0B1B3B]">{c.title}</p>
                          <p className="font-mono text-[11px] text-slate-500">{c.code} · {c.domain}</p>
                        </AcadTd>
                        <AcadTd>
                          <span className={`font-mono font-bold ${band.text}`}>{c.mastery_pct}%</span>
                          <p className="text-[11px] text-slate-500">{c.status ?? c.label}</p>
                        </AcadTd>
                        <AcadTd className="text-xs">
                          {c.confidence ?? "—"} ({c.evidence_count ?? 0} items)
                        </AcadTd>
                        <AcadTd>
                          <AcadPill tone={c.is_published_to_parent ? "ok" : "neutral"}>
                            {c.is_published_to_parent ? "Published" : "Staff only"}
                          </AcadPill>
                        </AcadTd>
                      </tr>
                    );
                  })}
                </AcadTable>
              )}
            </div>

            <div className="space-y-4 lg:col-span-5">
              <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
                Holistic Observations ({studentView.observations.length}) & Report Cards ({reportCards.length})
              </p>
              {studentView.observations.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-xs text-slate-500">
                  No holistic observations recorded yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {studentView.observations.slice(0, 4).map((o) => (
                    <div key={o.id} className="rounded-xl border border-slate-200/80 bg-white/80 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <AcadPill tone="gold">{o.domain.replace("_", " ")} · {o.descriptor_level}</AcadPill>
                        <span className="text-[11px] text-slate-400">{formatShortDate(o.observed_at)}</span>
                      </div>
                      <p className="mt-1.5 text-slate-700">{o.observation_text}</p>
                    </div>
                  ))}
                </div>
              )}

              {reportCards.length > 0 ? (
                <div className="space-y-2 pt-2">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B1B3B]">
                    <FileCheck2 className="h-3.5 w-3.5 text-[#C89B3C]" />
                    Examination Report Cards (M9)
                  </p>
                  {reportCards.map((rc) => (
                    <div key={rc.id} className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                      <span className="font-medium text-[#0B1B3B]">
                        {rc.percentage != null ? `${rc.percentage}%` : "Result"} {rc.grade ? `· Grade ${rc.grade}` : ""}
                      </span>
                      <AcadPill tone={rc.result_status === "pass" ? "ok" : "gold"}>{rc.result_status ?? "published"}</AcadPill>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        )}
      </AcadCard>

      {/* Record Evidence Modal */}
      {showEvModal ? (
        <AcadModal title="Record Competency Evidence" onClose={() => setShowEvModal(false)}>
          <form onSubmit={submitEvidence} className="space-y-4">
            <AcadField label="Competency *">
              <select className={m5Input} value={evCompId} onChange={(e) => setEvCompId(e.target.value)} required>
                <option value="">Select competency…</option>
                {competencies.map((c) => (
                  <option key={c.id} value={c.id}>{c.code} · {c.title}</option>
                ))}
              </select>
            </AcadField>
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Evidence Type *">
                <select className={m5Input} value={evType} onChange={(e) => setEvType(e.target.value as EvidenceType)}>
                  <option value="exam">Exam</option>
                  <option value="homework">Homework</option>
                  <option value="quiz">Quiz</option>
                  <option value="class_activity">Class Activity</option>
                  <option value="teacher_observation">Teacher Observation</option>
                </select>
              </AcadField>
              <AcadField label="Score % (0–100) *">
                <input type="number" min={0} max={100} className={m5Input} value={evScore} onChange={(e) => setEvScore(e.target.value)} required />
              </AcadField>
            </div>
            <AcadField label="Notes (optional)">
              <textarea className={`${m5Input} min-h-[72px]`} value={evNotes} onChange={(e) => setEvNotes(e.target.value)} />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowEvModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save & Recalculate</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {/* Holistic Observation Modal */}
      {showObsModal ? (
        <AcadModal title="Record Holistic Observation" onClose={() => setShowObsModal(false)}>
          <form onSubmit={submitObservation} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Domain *">
                <select className={m5Input} value={obsDomain} onChange={(e) => setObsDomain(e.target.value as CompetencyDomain)}>
                  <option value="academic">Academic</option>
                  <option value="cognitive">Cognitive</option>
                  <option value="social_emotional">Social-Emotional</option>
                  <option value="physical">Physical</option>
                  <option value="creative_cultural">Creative & Cultural</option>
                </select>
              </AcadField>
              <AcadField label="Descriptor Level *">
                <input className={m5Input} value={obsLevel} onChange={(e) => setObsLevel(e.target.value)} required />
              </AcadField>
            </div>
            <AcadField label="Observation *">
              <textarea className={`${m5Input} min-h-[84px]`} value={obsText} onChange={(e) => setObsText(e.target.value)} required />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowObsModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Observation</button>
            </div>
          </form>
        </AcadModal>
      ) : null}
    </div>
  );
}
