"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import type { ExamDirectory } from "../_lib/directory";
import {
  examsApi,
  groupSchedulesByDate,
  type ExamSchedule,
  type ExamTerm,
} from "../_lib/api";
import {
  EmptyState,
  ExamCard,
  InlineBanner,
  StatusBadge,
} from "../_components/ExamsUI";

export function ExamPortalPreviewConsole({ directory }: { directory: ExamDirectory }) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [terms, setTerms] = useState<ExamTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [schedules, setSchedules] = useState<ExamSchedule[]>([]);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Teacher Invigilator Duty Response state
  const [dutyId, setDutyId] = useState("");
  const [dutyResponse, setDutyResponse] = useState<"confirm" | "decline">("confirm");
  const [dutyReason, setDutyReason] = useState("");
  const [submittingDuty, setSubmittingDuty] = useState(false);

  const classMap = useMemo(
    () => new Map(directory.classes.map((c) => [c.id, c.name])),
    [directory.classes],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );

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
          message: err instanceof Error ? err.message : "Failed to load examination terms.",
        });
      });
    return () => {
      active = false;
    };
  }, [sessionId]);

  useEffect(() => {
    let active = true;
    if (!selectedTermId) return;
    examsApi
      .listSchedules(selectedTermId)
      .then((res) => {
        if (!active) return;
        setSchedules(res.items ?? []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load timetable schedules.",
        });
      });
    return () => {
      active = false;
    };
  }, [selectedTermId]);

  const filteredSchedules = useMemo(
    () => (classFilter ? schedules.filter((s) => s.class_id === classFilter) : schedules),
    [schedules, classFilter],
  );

  const groupedDates = useMemo(
    () => groupSchedulesByDate(filteredSchedules),
    [filteredSchedules],
  );

  const selectedTerm = useMemo(
    () => terms.find((t) => t.id === selectedTermId) ?? null,
    [terms, selectedTermId],
  );

  const handleDutyRespond = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dutyId.trim()) {
      setBanner({ tone: "warning", message: "Enter your assigned invigilator duty UUID." });
      return;
    }
    if (dutyResponse === "decline" && !dutyReason.trim()) {
      setBanner({ tone: "warning", message: "Provide a brief reason when declining an invigilator duty." });
      return;
    }
    setSubmittingDuty(true);
    setBanner(null);
    try {
      await examsApi.respondDuty(dutyId.trim(), {
        response: dutyResponse,
        reason: dutyReason.trim() || undefined,
      });
      setBanner({
        tone: "success",
        message:
          dutyResponse === "confirm"
            ? "Invigilator duty confirmed."
            : "Invigilator duty declined and flagged for reassignment.",
      });
      setDutyId("");
      setDutyReason("");
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to submit duty response.",
      });
    } finally {
      setSubmittingDuty(false);
    }
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {/* Published Student & Parent Timetable */}
      <ExamCard className="p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-[#0f1e3c]">
                Published Examination Timetable & Candidate Instructions
              </h2>
              {selectedTerm ? (
                <StatusBadge
                  tone={
                    selectedTerm.status === "published" || selectedTerm.status === "scheduled"
                      ? "emerald"
                      : "amber"
                  }
                >
                  {selectedTerm.status.replace("_", " ")}
                </StatusBadge>
              ) : null}
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Date-grouped examination schedule for students, parents, and invigilators.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <button
              type="button"
              onClick={() => window.print()}
              className="ex-btn ex-btn-secondary"
            >
              Print Timetable
            </button>
            <Link href="/admin/results" className="ex-btn ex-btn-gold">
              View Published Results (M10) →
            </Link>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-3 print:hidden">
          <div>
            <label htmlFor="portal-session" className="mb-1 block text-xs font-semibold text-slate-600">
              Academic Session
            </label>
            <select
              id="portal-session"
              className="ex-select"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
            >
              {directory.sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="portal-term" className="mb-1 block text-xs font-semibold text-slate-600">
              Examination Term
            </label>
            <select
              id="portal-term"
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
            <label htmlFor="portal-class" className="mb-1 block text-xs font-semibold text-slate-600">
              Filter by Class
            </label>
            <select
              id="portal-class"
              className="ex-select"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
            >
              <option value="">All Classes</option>
              {directory.classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {groupedDates.length === 0 ? (
          <EmptyState
            title="No scheduled papers to display"
            description="Once schedules are created and published for this term, students and parents will see the date-wise timetable here."
          />
        ) : (
          <div className="space-y-4">
            {groupedDates.map((group) => (
              <div
                key={group.date}
                className="rounded-xl border border-slate-200/80 bg-white/80 p-4"
              >
                <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2">
                  <span className="text-sm font-bold text-[#0f1e3c]">{group.date}</span>
                  <span className="text-xs text-slate-500">{group.items.length} paper(s)</span>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-lg border border-slate-200/70 bg-slate-50/70 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-[#0f1e3c]">
                            {subjectMap.get(item.subject_id) ?? "Subject"}
                          </div>
                          <div className="text-xs text-slate-600">
                            {classMap.get(item.class_id) ?? "Class"}
                          </div>
                        </div>
                        <StatusBadge tone="navy">
                          {item.start_time ? item.start_time.slice(0, 5) : "TBA"}
                        </StatusBadge>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-600">
                        <span>Duration: {item.duration_minutes ?? "—"} min</span>
                        <span>
                          Max: {item.max_theory_marks + item.max_internal_marks} (Pass:{" "}
                          {item.pass_marks})
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </ExamCard>

      {/* Teacher Invigilation Duty Confirmation + Candidate Instructions */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 print:hidden">
        <ExamCard className="p-5">
          <h3 className="mb-1 text-base font-bold text-[#0f1e3c]">
            Teacher Invigilator Duty Response
          </h3>
          <p className="mb-4 text-xs text-slate-600">
            Confirm or decline an assigned invigilation duty using the duty reference ID issued by
            the Examination Office.
          </p>
          <form onSubmit={handleDutyRespond} className="space-y-3">
            <div>
              <label htmlFor="duty-id" className="mb-1 block text-xs font-semibold text-slate-600">
                Duty Assignment UUID
              </label>
              <input
                id="duty-id"
                className="ex-input"
                placeholder="Paste duty UUID..."
                value={dutyId}
                onChange={(e) => setDutyId(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="duty-action" className="mb-1 block text-xs font-semibold text-slate-600">
                  Response
                </label>
                <select
                  id="duty-action"
                  className="ex-select"
                  value={dutyResponse}
                  onChange={(e) =>
                    setDutyResponse(e.target.value as "confirm" | "decline")
                  }
                >
                  <option value="confirm">Confirm Duty</option>
                  <option value="decline">Decline Duty</option>
                </select>
              </div>
              <div>
                <label htmlFor="duty-reason" className="mb-1 block text-xs font-semibold text-slate-600">
                  Reason (required if declining)
                </label>
                <input
                  id="duty-reason"
                  className="ex-input"
                  placeholder="Optional note or conflict reason"
                  value={dutyReason}
                  onChange={(e) => setDutyReason(e.target.value)}
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={submittingDuty}
              className="ex-btn ex-btn-primary"
            >
              {submittingDuty ? "Submitting..." : "Submit Duty Response"}
            </button>
          </form>
        </ExamCard>

        <ExamCard className="p-5">
          <h3 className="mb-2 text-base font-bold text-[#0f1e3c]">
            Standard Examination Day Guidelines
          </h3>
          <ul className="space-y-2 text-xs text-slate-700">
            <li>• Report to the allotted examination hall 20 minutes prior to the paper start time.</li>
            <li>• Carry the released Admit Card and school ID card for room and seat verification.</li>
            <li>• Electronic devices, smartwatches, and unauthorized notes are prohibited inside the hall.</li>
            <li>• Published marks, grades, and downloadable report cards are available exclusively in M10 Results once verified and handed off.</li>
          </ul>
          <div className="mt-4 rounded-xl border border-[#c8a24a]/30 bg-[#c8a24a]/10 px-3.5 py-2.5 text-xs text-[#6f4f0f]">
            <strong>Note on Parent & Student Self-Service Portal:</strong> Dedicated read-only
            student/parent admit card and personal timetable endpoints can plug directly into this
            layout once exposed by the backend.
          </div>
        </ExamCard>
      </div>
    </div>
  );
}
