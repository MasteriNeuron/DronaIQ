"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ExamDirectory } from "../_lib/directory";
import {
  buildExamCsv,
  computePassRate,
  downloadCsv,
  examsApi,
  generateIdempotencyKey,
  type ExamMarkRecord,
  type ExamSchedule,
  type ExamTerm,
} from "../_lib/api";
import { describeMarksSubmission } from "../_lib/submission";
import {
  EmptyState,
  ExamCard,
  InlineBanner,
  KpiTile,
  StatusBadge,
} from "../_components/ExamsUI";

interface DraftMarkRow {
  student_id: string;
  section_id: string;
  theory_marks: string;
  internal_marks: string;
  attendance_flag: "present" | "absent" | "medical_exempt";
  remarks: string;
  is_locked: boolean;
  verification_status: string | null;
}

export function EvaluationConsole({ directory }: { directory: ExamDirectory }) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [terms, setTerms] = useState<ExamTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState("");
  const [schedules, setSchedules] = useState<ExamSchedule[]>([]);
  const [selectedScheduleId, setSelectedScheduleId] = useState("");
  const [marks, setMarks] = useState<ExamMarkRecord[]>([]);
  const [draftRows, setDraftRows] = useState<DraftMarkRow[]>([]);
  const [readiness, setReadiness] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Quick-add student row state (for initial marks entry when no rows exist yet)
  const [newStudentId, setNewStudentId] = useState("");
  const [newSectionId, setNewSectionId] = useState(directory.sections[0]?.id ?? "");
  const [verifyReason, setVerifyReason] = useState("");

  // Student names for the marks ledger (the ledger itself only carries ids).
  const [studentNames, setStudentNames] = useState<Map<string, string>>(new Map());

  const nameOfStudent = (id: string) => studentNames.get(id) ?? `Student ${id.slice(0, 8)}`;

  const classMap = useMemo(
    () => new Map(directory.classes.map((c) => [c.id, c.name])),
    [directory.classes],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );
  const sectionMap = useMemo(
    () => new Map(directory.sections.map((s) => [s.id, s.display_label])),
    [directory.sections],
  );

  const selectedSchedule = useMemo(
    () => schedules.find((s) => s.id === selectedScheduleId) ?? null,
    [schedules, selectedScheduleId],
  );

  // Load terms for selected academic session
  const scheduleClassId = selectedSchedule?.class_id ?? "";
  useEffect(() => {
    if (!scheduleClassId) return;
    let live = true;
    fetch(`/api/v1/students?class_id=${encodeURIComponent(scheduleClassId)}&limit=200`, { credentials: "same-origin" })
      .then(async (r) => (r.ok ? ((await r.json()) as { items?: { id: string; full_name: string; admission_no?: string }[] }) : { items: [] }))
      .then((body) => {
        if (!live) return;
        const m = new Map<string, string>();
        for (const x of body.items ?? []) m.set(x.id, `${x.full_name}${x.admission_no ? ` (${x.admission_no})` : ""}`);
        setStudentNames(m);
      })
      .catch(() => {
        if (live) setStudentNames(new Map());
      });
    return () => {
      live = false;
    };
  }, [scheduleClassId]);

  useEffect(() => {
    let active = true;
    examsApi
      .listTerms(sessionId || undefined)
      .then((res) => {
        if (!active) return;
        const list = res.items ?? [];
        setTerms(list);
        setSelectedTermId((prev) =>
          prev && list.some((t) => t.id === prev) ? prev : (list[0]?.id ?? ""),
        );
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load exam terms.",
        });
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  // Load schedules for selected term
  useEffect(() => {
    let active = true;
    if (!selectedTermId) return;
    examsApi
      .listSchedules(selectedTermId)
      .then((res) => {
        if (!active) return;
        const list = res.items ?? [];
        setSchedules(list);
        setSelectedScheduleId((prev) =>
          prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? ""),
        );
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load exam schedules.",
        });
      });
    return () => {
      active = false;
    };
  }, [selectedTermId]);

  const hydrateDrafts = useCallback((records: ExamMarkRecord[]) => {
    setDraftRows(
      records.map((r) => ({
        student_id: r.student_id,
        section_id: r.section_id,
        theory_marks: r.theory_marks == null ? "" : String(r.theory_marks),
        internal_marks: r.internal_marks == null ? "" : String(r.internal_marks),
        attendance_flag: r.attendance_flag,
        remarks: r.remarks ?? "",
        is_locked: Boolean(r.is_locked),
        verification_status: r.verification_status ?? null,
      })),
    );
  }, []);

  const refreshMarksAndReadiness = useCallback(
    async (scheduleId: string) => {
      if (!scheduleId) return;
      setLoading(true);
      try {
        const [marksRes, readinessRes] = await Promise.allSettled([
          examsApi.getMarks(scheduleId),
          examsApi.getResultsReadiness(scheduleId),
        ]);
        if (marksRes.status === "fulfilled") {
          const items = marksRes.value.items ?? [];
          setMarks(items);
          hydrateDrafts(items);
        } else {
          setBanner({
            tone: "error",
            message:
              marksRes.reason instanceof Error
                ? marksRes.reason.message
                : "Failed to fetch marks ledger.",
          });
        }
        if (readinessRes.status === "fulfilled") {
          setReadiness(readinessRes.value);
        } else {
          setReadiness(null);
        }
      } finally {
        setLoading(false);
      }
    },
    [hydrateDrafts],
  );

  // Load marks & readiness when selectedScheduleId changes
  useEffect(() => {
    let active = true;
    if (!selectedScheduleId) return;
    Promise.allSettled([
      examsApi.getMarks(selectedScheduleId),
      examsApi.getResultsReadiness(selectedScheduleId),
    ]).then(([marksRes, readinessRes]) => {
      if (!active) return;
      if (marksRes.status === "fulfilled") {
        const items = marksRes.value.items ?? [];
        setMarks(items);
        hydrateDrafts(items);
      } else {
        setMarks([]);
        setDraftRows([]);
        setBanner({
          tone: "error",
          message:
            marksRes.reason instanceof Error
              ? marksRes.reason.message
              : "Failed to load marks for this schedule.",
        });
      }
      if (readinessRes.status === "fulfilled") {
        setReadiness(readinessRes.value);
      } else {
        setReadiness(null);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedScheduleId, hydrateDrafts]);

  const parsedMetrics = useMemo(() => {
    const passMarks = selectedSchedule?.pass_marks ?? 0;
    const normalized = draftRows.map((r) => ({
      theory_marks: r.theory_marks.trim() === "" ? null : Number(r.theory_marks),
      internal_marks: r.internal_marks.trim() === "" ? null : Number(r.internal_marks),
      attendance_flag: r.attendance_flag,
    }));
    return computePassRate(normalized, passMarks);
  }, [draftRows, selectedSchedule]);

  const updateRow = (index: number, patch: Partial<DraftMarkRow>) => {
    setDraftRows((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  };

  const handleAddRow = () => {
    const trimmed = newStudentId.trim();
    if (!trimmed || !newSectionId) {
      setBanner({ tone: "warning", message: "Enter a student ID and select a section to add a marks row." });
      return;
    }
    if (draftRows.some((r) => r.student_id === trimmed)) {
      setBanner({ tone: "warning", message: "That student is already in the marks ledger." });
      return;
    }
    setDraftRows((prev) => [
      ...prev,
      {
        student_id: trimmed,
        section_id: newSectionId,
        theory_marks: "",
        internal_marks: "",
        attendance_flag: "present",
        remarks: "",
        is_locked: false,
        verification_status: "draft",
      },
    ]);
    setNewStudentId("");
  };

  const handleSubmitLedger = async () => {
    if (!selectedScheduleId || !selectedSchedule) return;
    if (draftRows.length === 0) {
      setBanner({ tone: "warning", message: "Add at least one student mark row before submitting." });
      return;
    }

    // Client-side bounds validation
    for (const row of draftRows) {
      if (row.attendance_flag === "present") {
        const theory = row.theory_marks.trim() === "" ? 0 : Number(row.theory_marks);
        const internal = row.internal_marks.trim() === "" ? 0 : Number(row.internal_marks);
        if (Number.isNaN(theory) || theory < 0 || theory > selectedSchedule.max_theory_marks) {
          setBanner({
            tone: "error",
            message: `Theory marks for ${nameOfStudent(row.student_id)} must be between 0 and ${selectedSchedule.max_theory_marks}.`,
          });
          return;
        }
        if (
          Number.isNaN(internal) ||
          internal < 0 ||
          internal > selectedSchedule.max_internal_marks
        ) {
          setBanner({
            tone: "error",
            message: `Internal marks for ${nameOfStudent(row.student_id)} must be between 0 and ${selectedSchedule.max_internal_marks}.`,
          });
          return;
        }
      }
    }

    setBusyAction("submit");
    setBanner(null);
    try {
      const idempotencyKey = generateIdempotencyKey("m9-marks");
      const payloadRows = draftRows.map((r) => ({
        student_id: r.student_id,
        section_id: r.section_id,
        theory_marks:
          r.attendance_flag === "present" && r.theory_marks.trim() !== ""
            ? Number(r.theory_marks)
            : null,
        internal_marks:
          r.attendance_flag === "present" && r.internal_marks.trim() !== ""
            ? Number(r.internal_marks)
            : null,
        attendance_flag: r.attendance_flag,
        remarks: r.remarks.trim() || null,
      }));
      const res = await examsApi.submitMarksLedger(selectedScheduleId, idempotencyKey, payloadRows);
      const outcome = describeMarksSubmission(res, nameOfStudent);
      if (!outcome.ok) {
        setBanner({ tone: "error", message: outcome.message });
        return;
      }
      setBanner({
        tone: "success",
        message: `Saved marks for ${payloadRows.length} student${payloadRows.length === 1 ? "" : "s"}.`,
      });
      await refreshMarksAndReadiness(selectedScheduleId);
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to submit marks ledger.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleVerification = async (decision: "verify" | "reject") => {
    if (!selectedScheduleId) return;
    if (decision === "reject" && !verifyReason.trim()) {
      setBanner({ tone: "warning", message: "Please provide a reason before rejecting submitted marks." });
      return;
    }
    setBusyAction(decision);
    setBanner(null);
    try {
      await examsApi.verifyMarks(selectedScheduleId, {
        decision,
        reason: verifyReason.trim() || undefined,
      });
      setBanner({
        tone: "success",
        message:
          decision === "verify"
            ? "Marks verified and locked for moderation/results handoff."
            : "Marks rejected and returned to teacher for revision.",
      });
      setVerifyReason("");
      await refreshMarksAndReadiness(selectedScheduleId);
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : `Failed to ${decision} marks.`,
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResultsHandoff = async () => {
    if (!selectedScheduleId) return;
    setBusyAction("handoff");
    setBanner(null);
    try {
      await examsApi.requestResultsHandoff(selectedScheduleId);
      setBanner({
        tone: "success",
        message:
          "Verified marks handed off to M10 Results & Report Cards. Report card compilation continues in M10.",
      });
      await refreshMarksAndReadiness(selectedScheduleId);
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to hand off marks to M10 Results.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = () => {
    if (!selectedSchedule || draftRows.length === 0) return;
    const csv = buildExamCsv(
      [
        "Student ID",
        "Section",
        "Attendance",
        `Theory (/${selectedSchedule.max_theory_marks})`,
        `Internal (/${selectedSchedule.max_internal_marks})`,
        "Total",
        "Status",
        "Remarks",
      ],
      draftRows.map((r) => {
        const total =
          r.attendance_flag === "present"
            ? (Number(r.theory_marks) || 0) + (Number(r.internal_marks) || 0)
            : "";
        return [
          r.student_id,
          sectionMap.get(r.section_id) ?? r.section_id,
          r.attendance_flag,
          r.theory_marks,
          r.internal_marks,
          total,
          r.verification_status ?? "draft",
          r.remarks,
        ];
      }),
    );
    downloadCsv(`exam-marks-${selectedSchedule.id.slice(0, 8)}.csv`, csv);
  };

  const isReadyForHandoff = Boolean(readiness?.ready ?? readiness?.is_ready);
  const readinessBlockers = Array.isArray(readiness?.blockers)
    ? (readiness.blockers as string[])
    : [];

  return (
    <div className="space-y-6">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {/* Context Selectors */}
      <ExamCard className="p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="eval-session" className="mb-1 block text-xs font-semibold text-slate-600">
                Academic Session
              </label>
              <select
                id="eval-session"
                className="ex-select"
                value={sessionId}
                onChange={(e) => setSessionId(e.target.value)}
              >
                {directory.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.is_current ? " (Current)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="eval-term" className="mb-1 block text-xs font-semibold text-slate-600">
                Examination Term
              </label>
              <select
                id="eval-term"
                className="ex-select"
                value={selectedTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
              >
                {terms.length === 0 ? <option value="">No terms found</option> : null}
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.term_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="eval-schedule" className="mb-1 block text-xs font-semibold text-slate-600">
                Subject Schedule
              </label>
              <select
                id="eval-schedule"
                className="ex-select"
                value={selectedScheduleId}
                onChange={(e) => setSelectedScheduleId(e.target.value)}
              >
                {schedules.length === 0 ? <option value="">No schedules found</option> : null}
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {classMap.get(s.class_id) ?? "Class"} · {subjectMap.get(s.subject_id) ?? "Subject"}
                    {s.exam_date ? ` (${s.exam_date})` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={draftRows.length === 0}
              className="ex-btn ex-btn-secondary"
            >
              Export Marks CSV
            </button>
            <button
              type="button"
              onClick={() => refreshMarksAndReadiness(selectedScheduleId)}
              disabled={!selectedScheduleId || loading}
              className="ex-btn ex-btn-secondary"
            >
              {loading ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>
      </ExamCard>

      {/* Live Evaluation KPIs */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <KpiTile
          label="Ledger Rows"
          value={draftRows.length}
          hint={`${marks.length} persisted`}
        />
        <KpiTile
          label="Appeared"
          value={parsedMetrics.appeared}
          hint={`${parsedMetrics.absent} absent`}
          tone="navy"
        />
        <KpiTile
          label="Passed"
          value={parsedMetrics.passed}
          hint={
            selectedSchedule
              ? `Pass mark: ${selectedSchedule.pass_marks}/${selectedSchedule.max_theory_marks + selectedSchedule.max_internal_marks}`
              : "Select schedule"
          }
          tone="emerald"
        />
        <KpiTile
          label="Below Pass"
          value={parsedMetrics.failed}
          tone={parsedMetrics.failed > 0 ? "rose" : "navy"}
        />
        <KpiTile
          label="Pass Rate"
          value={parsedMetrics.passPct != null ? `${parsedMetrics.passPct}%` : "—"}
          tone={
            parsedMetrics.passPct == null
              ? "navy"
              : parsedMetrics.passPct >= 80
                ? "emerald"
                : "amber"
          }
        />
      </div>

      {/* Marks Entry Ledger */}
      <ExamCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0f1e3c]">Marks Entry & Evaluation Ledger</h2>
            <p className="text-xs text-slate-600">
              {selectedSchedule
                ? `Max Theory: ${selectedSchedule.max_theory_marks} · Max Internal: ${selectedSchedule.max_internal_marks} · Pass Marks: ${selectedSchedule.pass_marks}`
                : "Select an examination schedule to enter or review marks."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleSubmitLedger}
              disabled={!selectedScheduleId || busyAction !== null || draftRows.length === 0}
              className="ex-btn ex-btn-primary"
            >
              {busyAction === "submit" ? "Submitting..." : "Submit Marks Ledger"}
            </button>
          </div>
        </div>

        {/* Add student row strip */}
        <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3">
          <div className="min-w-[200px] flex-1">
            <label htmlFor="add-student-id" className="mb-1 block text-xs font-semibold text-slate-600">
              Add Student to Ledger
            </label>
            <PersonSelect kind="student" id="add-student-id" className="ex-input" value={newStudentId} onChange={setNewStudentId} />
          </div>
          <div className="min-w-[200px]">
            <label htmlFor="add-section-id" className="mb-1 block text-xs font-semibold text-slate-600">
              Section
            </label>
            <select
              id="add-section-id"
              className="ex-select"
              value={newSectionId}
              onChange={(e) => setNewSectionId(e.target.value)}
            >
              {directory.sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.display_label}
                </option>
              ))}
            </select>
          </div>
          <button type="button" onClick={handleAddRow} className="ex-btn ex-btn-secondary">
            + Add Row
          </button>
        </div>

        {draftRows.length === 0 ? (
          <EmptyState
            title="No mark records yet for this schedule"
            description="Add student rows above or populate registrations on the Operations tab, then submit marks idempotently."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="ex-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Section</th>
                  <th>Attendance</th>
                  <th>Theory</th>
                  <th>Internal</th>
                  <th>Total</th>
                  <th>Remarks</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {draftRows.map((row, idx) => {
                  const total =
                    row.attendance_flag === "present"
                      ? (Number(row.theory_marks) || 0) + (Number(row.internal_marks) || 0)
                      : null;
                  const passed =
                    total != null && selectedSchedule ? total >= selectedSchedule.pass_marks : null;
                  return (
                    <tr key={row.student_id}>
                      <td className="text-xs font-medium text-slate-800">
                        {nameOfStudent(row.student_id)}
                      </td>
                      <td className="text-xs text-slate-600">
                        {sectionMap.get(row.section_id) ?? row.section_id.slice(0, 8)}
                      </td>
                      <td>
                        <select
                          aria-label={`Attendance for ${row.student_id}`}
                          className="ex-select !py-1.5 text-xs"
                          disabled={row.is_locked}
                          value={row.attendance_flag}
                          onChange={(e) =>
                            updateRow(idx, {
                              attendance_flag: e.target.value as DraftMarkRow["attendance_flag"],
                            })
                          }
                        >
                          <option value="present">Present</option>
                          <option value="absent">Absent</option>
                          <option value="medical_exempt">Medical Exempt</option>
                        </select>
                      </td>
                      <td>
                        <input
                          aria-label={`Theory marks for ${row.student_id}`}
                          type="number"
                          min={0}
                          max={selectedSchedule?.max_theory_marks ?? 100}
                          disabled={row.is_locked || row.attendance_flag !== "present"}
                          className="ex-input !w-20 !py-1.5 text-xs"
                          value={row.theory_marks}
                          onChange={(e) => updateRow(idx, { theory_marks: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          aria-label={`Internal marks for ${row.student_id}`}
                          type="number"
                          min={0}
                          max={selectedSchedule?.max_internal_marks ?? 100}
                          disabled={row.is_locked || row.attendance_flag !== "present"}
                          className="ex-input !w-20 !py-1.5 text-xs"
                          value={row.internal_marks}
                          onChange={(e) => updateRow(idx, { internal_marks: e.target.value })}
                        />
                      </td>
                      <td className="font-semibold text-[#0f1e3c]">
                        {total == null ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span className={passed ? "text-emerald-700" : "text-rose-700"}>
                            {total}
                          </span>
                        )}
                      </td>
                      <td>
                        <input
                          aria-label={`Remarks for ${row.student_id}`}
                          className="ex-input !min-w-[140px] !py-1.5 text-xs"
                          disabled={row.is_locked}
                          placeholder="Optional note"
                          value={row.remarks}
                          onChange={(e) => updateRow(idx, { remarks: e.target.value })}
                        />
                      </td>
                      <td>
                        <StatusBadge
                          tone={
                            row.is_locked
                              ? "emerald"
                              : row.verification_status === "rejected"
                                ? "rose"
                                : "slate"
                          }
                        >
                          {row.is_locked ? "Verified" : (row.verification_status ?? "Draft")}
                        </StatusBadge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ExamCard>

      {/* Moderation / Verification & M10 Handoff */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ExamCard className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-[#0f1e3c]">Principal / Exam Cell Verification</h3>
            <StatusBadge tone={directory.canManage ? "gold" : "slate"}>
              {directory.canManage ? "Approver Access" : "Teacher View"}
            </StatusBadge>
          </div>
          <p className="mb-4 text-xs text-slate-600">
            Verify submitted marks to lock the ledger before M10 handoff, or reject with a reason to
            reopen teacher entry.
          </p>
          <div className="space-y-3">
            <div>
              <label htmlFor="verify-reason" className="mb-1 block text-xs font-semibold text-slate-600">
                Verification / Rejection Note
              </label>
              <input
                id="verify-reason"
                className="ex-input"
                placeholder="Required when rejecting; optional note when verifying"
                value={verifyReason}
                onChange={(e) => setVerifyReason(e.target.value)}
                disabled={!directory.canManage}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!directory.canManage || !selectedScheduleId || busyAction !== null}
                onClick={() => handleVerification("verify")}
                className="ex-btn ex-btn-primary"
              >
                {busyAction === "verify" ? "Verifying..." : "Verify & Lock Marks"}
              </button>
              <button
                type="button"
                disabled={!directory.canManage || !selectedScheduleId || busyAction !== null}
                onClick={() => handleVerification("reject")}
                className="ex-btn ex-btn-secondary text-rose-700"
              >
                {busyAction === "reject" ? "Rejecting..." : "Reject to Teacher"}
              </button>
            </div>
          </div>
        </ExamCard>

        <ExamCard className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-[#0f1e3c]">M10 Results & Report Card Handoff</h3>
            <StatusBadge tone={isReadyForHandoff ? "emerald" : "amber"}>
              {isReadyForHandoff ? "Ready for M10" : "Pending Checks"}
            </StatusBadge>
          </div>
          <p className="mb-3 text-xs text-slate-600">
            M9 owns examination evaluation and marks verification. Report cards, GPA calculation,
            and published result transcripts live in M10 Results.
          </p>
          {readinessBlockers.length > 0 ? (
            <ul className="mb-4 list-disc space-y-1 pl-5 text-xs text-amber-800">
              {readinessBlockers.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!directory.canManage || !selectedScheduleId || busyAction !== null}
              onClick={handleResultsHandoff}
              className="ex-btn ex-btn-gold"
            >
              {busyAction === "handoff" ? "Handing Off..." : "Hand Off to M10 Results"}
            </button>
            <Link
              href="/admin/results"
              className="text-xs font-semibold text-[#0f1e3c] underline underline-offset-4 hover:text-[#9c7216]"
            >
              Open M10 Results & Report Cards →
            </Link>
          </div>
        </ExamCard>
      </div>
    </div>
  );
}
