"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { ExamDirectory } from "./_lib/directory";
import {
  buildExamCsv,
  downloadCsv,
  examsApi,
  groupSchedulesByDate,
  validateScheduleMarks,
  type ExamSchedule,
  type ExamTerm,
} from "./_lib/api";
import {
  EmptyState,
  ExamCard,
  InlineBanner,
  KpiTile,
  ModalDialog,
  StatusBadge,
} from "./_components/ExamsUI";

export function ExamsOverviewConsole({ directory }: { directory: ExamDirectory }) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [terms, setTerms] = useState<ExamTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState("");
  const [schedules, setSchedules] = useState<ExamSchedule[]>([]);
  const [classFilter, setClassFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create Term modal
  const [termModalOpen, setTermModalOpen] = useState(false);
  const [termName, setTermName] = useState("");
  const [termCode, setTermCode] = useState("");
  const [termWeightage, setTermWeightage] = useState(50);
  const [termStarts, setTermStarts] = useState("");
  const [termEnds, setTermEnds] = useState("");
  const [termScaleId, setTermScaleId] = useState(
    directory.gradingScales.find((g) => g.is_default)?.id ?? directory.gradingScales[0]?.id ?? "",
  );
  const [savingTerm, setSavingTerm] = useState(false);

  // Create Schedule modal
  const [schedModalOpen, setSchedModalOpen] = useState(false);
  const [schedClassId, setSchedClassId] = useState(directory.classes[0]?.id ?? "");
  const [schedSubjectId, setSchedSubjectId] = useState(directory.subjects[0]?.id ?? "");
  const [schedDate, setSchedDate] = useState("");
  const [schedTime, setSchedTime] = useState("09:00");
  const [schedDuration, setSchedDuration] = useState(180);
  const [schedTheory, setSchedTheory] = useState(80);
  const [schedInternal, setSchedInternal] = useState(20);
  const [schedPass, setSchedPass] = useState(33);
  const [savingSched, setSavingSched] = useState(false);

  const classMap = useMemo(
    () => new Map(directory.classes.map((c) => [c.id, c.name])),
    [directory.classes],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );

  useEffect(() => {
    if (!sessionId) {
      let active = true;
      Promise.resolve().then(() => {
        if (active) setLoading(false);
      });
      return () => {
        active = false;
      };
    }
    let active = true;
    examsApi
      .listTerms(sessionId)
      .then((res) => {
        if (!active) return;
        const list = res.items ?? [];
        setTerms(list);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load examination terms.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  const effectiveTermId = selectedTermId && terms.some((t) => t.id === selectedTermId)
    ? selectedTermId
    : terms[0]?.id ?? "";

  const activeTerm = useMemo(
    () => terms.find((t) => t.id === effectiveTermId) ?? null,
    [terms, effectiveTermId],
  );

  useEffect(() => {
    if (!effectiveTermId) {
      let active = true;
      Promise.resolve().then(() => {
        if (active) setSchedules([]);
      });
      return () => {
        active = false;
      };
    }
    let active = true;
    examsApi
      .listSchedules(effectiveTermId)
      .then((res) => {
        if (!active) return;
        setSchedules(res.items ?? []);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load exam schedules.");
      });
    return () => {
      active = false;
    };
  }, [effectiveTermId]);

  const filteredSchedules = useMemo(
    () => (classFilter ? schedules.filter((s) => s.class_id === classFilter) : schedules),
    [schedules, classFilter],
  );

  const groupedCalendar = useMemo(
    () => groupSchedulesByDate(filteredSchedules),
    [filteredSchedules],
  );

  const marksValidation = useMemo(
    () => validateScheduleMarks(schedTheory, schedInternal, schedPass),
    [schedTheory, schedInternal, schedPass],
  );

  async function handleCreateTerm(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionId) return;
    setSavingTerm(true);
    setError(null);
    try {
      const created = await examsApi.createTerm({
        academic_session_id: sessionId,
        grading_scale_id: termScaleId || null,
        name: termName.trim(),
        term_code: termCode.trim(),
        weightage_pct: termWeightage,
        starts_on: termStarts || null,
        ends_on: termEnds || null,
      });
      setTerms((prev) => [created, ...prev]);
      setSelectedTermId(created.id);
      setTermModalOpen(false);
      setTermName("");
      setTermCode("");
      setNotice(`Examination term "${created.name}" created.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create exam term.");
    } finally {
      setSavingTerm(false);
    }
  }

  async function handleCreateSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveTermId || !marksValidation.valid) return;
    setSavingSched(true);
    setError(null);
    try {
      const created = await examsApi.createSchedule(effectiveTermId, {
        class_id: schedClassId,
        subject_id: schedSubjectId,
        exam_date: schedDate || null,
        start_time: schedTime || null,
        duration_minutes: schedDuration || null,
        max_theory_marks: schedTheory,
        max_internal_marks: schedInternal,
        pass_marks: schedPass,
      });
      setSchedules((prev) => [...prev, created]);
      setSchedModalOpen(false);
      setNotice("Subject examination schedule added.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create exam schedule.");
    } finally {
      setSavingSched(false);
    }
  }

  async function handlePublishTermSchedule() {
    if (!effectiveTermId) return;
    setPublishing(true);
    setError(null);
    setNotice(null);
    try {
      await examsApi.publishSchedule(effectiveTermId);
      setNotice("Examination timetable published for this term.");
      const refreshed = await examsApi.listTerms(sessionId);
      setTerms(refreshed.items ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish examination schedule.");
    } finally {
      setPublishing(false);
    }
  }

  function handleExportCsv() {
    const headers = [
      "Date",
      "Start Time",
      "Duration (min)",
      "Class",
      "Subject",
      "Max Theory",
      "Max Internal",
      "Pass Marks",
    ];
    const rows = filteredSchedules.map((s) => [
      s.exam_date ?? "Unscheduled",
      s.start_time ?? "",
      s.duration_minutes ?? "",
      classMap.get(s.class_id) ?? s.class_id,
      subjectMap.get(s.subject_id) ?? s.subject_id,
      s.max_theory_marks,
      s.max_internal_marks,
      s.pass_marks,
    ]);
    downloadCsv(
      `exam-schedule-${activeTerm?.term_code || "term"}.csv`,
      buildExamCsv(headers, rows),
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Hero */}
      <header className="ex-hero">
        <div className="ex-hero-inner">
          <div>
            <div className="ex-eyebrow">M9 · Examinations &amp; Assessments</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Examination Command Centre
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Configure academic exam terms, class and subject timetables, venues, question papers,
              and verified marks handoff to M10 Results for {directory.tenantName}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 ex-no-print">
            <select
              aria-label="Academic session"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              className="rounded-xl border border-white/25 bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur-sm focus:outline-none"
            >
              {directory.sessions.map((s) => (
                <option key={s.id} value={s.id} className="text-slate-900">
                  {s.name} {s.is_current ? "(Current)" : ""}
                </option>
              ))}
            </select>
            {directory.canManage ? (
              <button
                type="button"
                onClick={() => setTermModalOpen(true)}
                className="ex-btn ex-btn-gold"
              >
                + New Exam Term
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {/* KPI Row */}
      <div className="ex-kpi-grid">
        <KpiTile
          label="Exam Terms"
          value={loading ? "…" : terms.length}
          hint={activeTerm ? `Active: ${activeTerm.name}` : "No term selected"}
          tone="navy"
        />
        <KpiTile
          label="Scheduled Papers"
          value={loading ? "…" : schedules.length}
          hint={`${groupedCalendar.length} exam date${groupedCalendar.length === 1 ? "" : "s"}`}
          tone="gold"
        />
        <KpiTile
          label="Venues Configured"
          value={directory.venues.filter((v) => v.is_active).length}
          hint={`${directory.venues.reduce((a, v) => a + (v.is_active ? v.capacity : 0), 0)} total seats`}
          tone="emerald"
        />
        <KpiTile
          label="Exam Sessions"
          value={directory.examSessions.length}
          hint="Written, practical & oral sittings"
          tone="navy"
        />
      </div>

      {/* Term Selector & Actions */}
      <ExamCard className="p-4 ex-no-print">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Examination Term
              <select
                value={effectiveTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
                className="ex-select min-w-[220px]"
              >
                {terms.length === 0 ? (
                  <option value="">No terms in session</option>
                ) : (
                  terms.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.term_code}) — {t.status}
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Filter by Class
              <select
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className="ex-select min-w-[160px]"
              >
                <option value="">All Classes</option>
                {directory.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap gap-2">
            {directory.canManage && effectiveTermId ? (
              <>
                <button
                  type="button"
                  onClick={() => setSchedModalOpen(true)}
                  className="ex-btn ex-btn-primary"
                >
                  + Add Subject Exam
                </button>
                <button
                  type="button"
                  disabled={publishing || schedules.length === 0}
                  onClick={() => void handlePublishTermSchedule()}
                  className="ex-btn ex-btn-gold"
                >
                  {publishing ? "Publishing…" : "Publish Timetable"}
                </button>
              </>
            ) : null}
            <button
              type="button"
              disabled={filteredSchedules.length === 0}
              onClick={handleExportCsv}
              className="ex-btn ex-btn-secondary"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="ex-btn ex-btn-secondary"
            >
              🖨 Print Schedule
            </button>
          </div>
        </div>
      </ExamCard>

      {/* Examination Calendar Timeline */}
      <ExamCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0f1e3c]">
              {activeTerm ? `${activeTerm.name} — Examination Calendar` : "Examination Calendar"}
            </h2>
            <p className="text-xs text-slate-500">
              Class and subject-wise exam dates, timings, duration, and mark distribution.
            </p>
          </div>
          {activeTerm ? (
            <div className="flex items-center gap-2">
              <StatusBadge tone="gold">{activeTerm.weightage_pct}% weightage</StatusBadge>
              <StatusBadge tone={activeTerm.status === "published" ? "emerald" : "navy"}>
                {activeTerm.status.replace("_", " ")}
              </StatusBadge>
            </div>
          ) : null}
        </div>

        {loading ? (
          <p className="py-8 text-center text-sm text-slate-500">Loading examination schedule…</p>
        ) : groupedCalendar.length === 0 ? (
          <EmptyState
            title="No subject exams scheduled"
            description="Add class and subject schedules to build the examination timetable for this term."
            action={
              directory.canManage && effectiveTermId ? (
                <button
                  type="button"
                  onClick={() => setSchedModalOpen(true)}
                  className="ex-btn ex-btn-primary"
                >
                  Add First Subject Exam
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="flex flex-col gap-4">
            {groupedCalendar.map((group) => (
              <div
                key={group.date}
                className="rounded-xl border border-slate-200 bg-white/90 p-4"
              >
                <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="font-mono text-sm font-bold text-[#0f1e3c]">{group.date}</span>
                  <StatusBadge tone="slate">
                    {group.items.length} paper{group.items.length === 1 ? "" : "s"}
                  </StatusBadge>
                </div>
                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-bold text-[#0f1e3c]">
                            {subjectMap.get(item.subject_id) ?? "Subject"}
                          </span>
                          <StatusBadge tone="navy">
                            {classMap.get(item.class_id) ?? "Class"}
                          </StatusBadge>
                        </div>
                        <div className="mt-1.5 text-xs text-slate-600">
                          {item.start_time ? `Starts ${item.start_time}` : "Time TBD"}
                          {item.duration_minutes ? ` · ${item.duration_minutes} mins` : ""}
                        </div>
                        <div className="mt-1 text-[11px] font-medium text-slate-500">
                          Theory {item.max_theory_marks} + Internal {item.max_internal_marks} · Pass{" "}
                          {item.pass_marks}
                        </div>
                      </div>
                      <div className="flex items-center justify-end gap-2 pt-1 ex-no-print">
                        <Link
                          href={`/admin/exams/evaluation?schedule=${encodeURIComponent(item.id)}`}
                          className="text-xs font-semibold text-[#9c7216] hover:underline"
                        >
                          Marks Ledger →
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </ExamCard>

      {/* Create Term Modal */}
      <ModalDialog
        open={termModalOpen}
        title="Create Examination Term"
        subtitle="Configure term dates, code, weightage, and grading scale."
        onClose={() => setTermModalOpen(false)}
      >
        <form onSubmit={handleCreateTerm} className="flex flex-col gap-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Term Name
              <input
                type="text"
                required
                maxLength={200}
                placeholder="e.g. Term 1 Half-Yearly Exam"
                value={termName}
                onChange={(e) => setTermName(e.target.value)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Term Code
              <input
                type="text"
                required
                maxLength={30}
                placeholder="e.g. T1-2026"
                value={termCode}
                onChange={(e) => setTermCode(e.target.value)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Weightage (%)
              <input
                type="number"
                min={1}
                max={100}
                value={termWeightage}
                onChange={(e) => setTermWeightage(Number(e.target.value) || 50)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Grading Scale
              <select
                value={termScaleId}
                onChange={(e) => setTermScaleId(e.target.value)}
                className="ex-select"
              >
                <option value="">Default Scale</option>
                {directory.gradingScales.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Starts On
              <input
                type="date"
                value={termStarts}
                onChange={(e) => setTermStarts(e.target.value)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Ends On
              <input
                type="date"
                value={termEnds}
                onChange={(e) => setTermEnds(e.target.value)}
                className="ex-input"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setTermModalOpen(false)}
              className="ex-btn ex-btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" disabled={savingTerm} className="ex-btn ex-btn-primary">
              {savingTerm ? "Creating…" : "Create Term"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Create Schedule Modal */}
      <ModalDialog
        open={schedModalOpen}
        title="Schedule Subject Examination"
        subtitle="Define exam date, start time, duration, and mark boundaries."
        onClose={() => setSchedModalOpen(false)}
      >
        <form onSubmit={handleCreateSchedule} className="flex flex-col gap-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Class
              <select
                value={schedClassId}
                onChange={(e) => setSchedClassId(e.target.value)}
                className="ex-select"
              >
                {directory.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Subject
              <select
                value={schedSubjectId}
                onChange={(e) => setSchedSubjectId(e.target.value)}
                className="ex-select"
              >
                {directory.subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Exam Date
              <input
                type="date"
                value={schedDate}
                onChange={(e) => setSchedDate(e.target.value)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Start Time (24h)
              <input
                type="time"
                value={schedTime}
                onChange={(e) => setSchedTime(e.target.value)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Duration (minutes)
              <input
                type="number"
                min={15}
                max={600}
                value={schedDuration}
                onChange={(e) => setSchedDuration(Number(e.target.value) || 180)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Max Theory Marks
              <input
                type="number"
                min={0}
                max={999}
                value={schedTheory}
                onChange={(e) => setSchedTheory(Number(e.target.value) || 0)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Max Internal Marks
              <input
                type="number"
                min={0}
                max={999}
                value={schedInternal}
                onChange={(e) => setSchedInternal(Number(e.target.value) || 0)}
                className="ex-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Pass Marks
              <input
                type="number"
                min={0}
                max={999}
                value={schedPass}
                onChange={(e) => setSchedPass(Number(e.target.value) || 0)}
                className="ex-input"
              />
            </label>
          </div>
          {!marksValidation.valid ? (
            <InlineBanner tone="error" message={marksValidation.error ?? "Invalid marks."} />
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSchedModalOpen(false)}
              className="ex-btn ex-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSched || !marksValidation.valid}
              className="ex-btn ex-btn-primary"
            >
              {savingSched ? "Saving…" : "Save Schedule"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
