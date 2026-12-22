"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TimetableDirectory } from "../_lib/directory";
import {
  WEEKDAYS,
  isSundayYmd,
  timetableApi,
  todayYmd,
  weekdayLabel,
  weekdayShort,
  type SubstitutionItem,
  type SuggestSubstitutionsResponse,
  type TeacherSelfServiceTimetable,
  type TimetableSlot,
} from "../_lib/api";
import {
  EmptyState,
  InlineBanner,
  StatusBadge,
  TimetableCard,
} from "../_components/TimetableUI";

type TabKey = "engine" | "log" | "self";

export function SubstitutionsConsole({ directory }: { directory: TimetableDirectory }) {
  const [tab, setTab] = useState<TabKey>(directory.canManage ? "engine" : "self");
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [date, setDate] = useState(todayYmd());
  const [absentStaffId, setAbsentStaffId] = useState(directory.teachers[0]?.id ?? "");
  const [reason, setReason] = useState("");

  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [substitutions, setSubstitutions] = useState<SubstitutionItem[]>([]);
  const [suggestionResult, setSuggestionResult] = useState<SuggestSubstitutionsResponse | null>(
    null,
  );
  const [selfTimetable, setSelfTimetable] = useState<TeacherSelfServiceTimetable | null>(null);
  const [selfError, setSelfError] = useState<string | null>(null);

  const [loading, setLoading] = useState(true);
  const [suggesting, setSuggesting] = useState(false);
  const [assigningKey, setAssigningKey] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Manual emergency cover form
  const [manualSlotId, setManualSlotId] = useState("");
  const [manualSubStaffId, setManualSubStaffId] = useState("");

  const teacherMap = useMemo(
    () => new Map(directory.teachers.map((t) => [t.id, t.full_name])),
    [directory.teachers],
  );
  const sectionMap = useMemo(
    () => new Map(directory.sections.map((s) => [s.id, s.display_label])),
    [directory.sections],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );
  const slotMap = useMemo(() => new Map(slots.map((s) => [s.id, s])), [slots]);

  const sundaySelected = useMemo(() => isSundayYmd(date), [date]);

  const fetchBase = useCallback(async () => {
    const [subsRes, slotsRes] = await Promise.all([
      timetableApi.listSubstitutions({ date }).catch(() => ({ items: [] as SubstitutionItem[] })),
      sessionId
        ? timetableApi.listSlots({ academic_session_id: sessionId })
        : Promise.resolve({ items: [] as TimetableSlot[] }),
    ]);
    return {
      subs: subsRes.items ?? [],
      slots: (slotsRes.items ?? []).filter((s) => s.is_active),
    };
  }, [date, sessionId]);

  const loadBase = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchBase();
      setSubstitutions(res.subs);
      setSlots(res.slots);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load substitutions.");
    } finally {
      setLoading(false);
    }
  }, [fetchBase]);

  useEffect(() => {
    let active = true;
    fetchBase()
      .then((res) => {
        if (!active) return;
        setSubstitutions(res.subs);
        setSlots(res.slots);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load substitutions.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchBase]);

  useEffect(() => {
    if (tab !== "self") return;
    let active = true;
    timetableApi
      .getTeacherSelfTimetable(date)
      .then((data) => {
        if (!active) return;
        setSelfTimetable(data);
        setSelfError(null);
      })
      .catch((e) => {
        if (!active) return;
        setSelfTimetable(null);
        setSelfError(
          e instanceof Error
            ? e.message
            : "Self-service timetable is available only for accounts linked to an active teaching staff profile.",
        );
      });
    return () => {
      active = false;
    };
  }, [tab, date]);

  const activeAssignedBySlot = useMemo(() => {
    const map = new Map<string, SubstitutionItem>();
    for (const sub of substitutions) {
      if (sub.status !== "cancelled" && sub.substitution_date === date) {
        map.set(sub.timetable_slot_id, sub);
      }
    }
    return map;
  }, [substitutions, date]);

  async function handleRunSuggestions(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionId || !absentStaffId || sundaySelected) return;
    setSuggesting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await timetableApi.suggestSubstitutions({
        date,
        absent_staff_id: absentStaffId,
        academic_session_id: sessionId,
      });
      setSuggestionResult(res);
      if (res.slots.length === 0) {
        setNotice(
          `${teacherMap.get(absentStaffId) ?? "Selected teacher"} has no scheduled classes on ${weekdayLabel(res.day_of_week)}.`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate substitute suggestions.");
    } finally {
      setSuggesting(false);
    }
  }

  async function handleAssign(slotId: string, subStaffId: string, absentId: string) {
    setAssigningKey(`${slotId}:${subStaffId}`);
    setError(null);
    setNotice(null);
    try {
      await timetableApi.assignSubstitution({
        timetable_slot_id: slotId,
        substitution_date: date,
        absent_staff_id: absentId,
        substitute_staff_id: subStaffId,
        reason: reason.trim() || null,
      });
      setNotice(
        `Assigned ${teacherMap.get(subStaffId) ?? "substitute"} to cover Period ${slotMap.get(slotId)?.period_no ?? ""} on ${date}.`,
      );
      await loadBase();
      if (suggestionResult && absentStaffId === absentId) {
        const refreshed = await timetableApi
          .suggestSubstitutions({ date, absent_staff_id: absentId, academic_session_id: sessionId })
          .catch(() => null);
        if (refreshed) setSuggestionResult(refreshed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign substitute.");
    } finally {
      setAssigningKey(null);
    }
  }

  async function handleManualEmergencyAssign(e: React.FormEvent) {
    e.preventDefault();
    const slot = slotMap.get(manualSlotId);
    if (!slot || !manualSubStaffId) return;
    await handleAssign(slot.id, manualSubStaffId, slot.staff_id);
    setManualSlotId("");
    setManualSubStaffId("");
  }

  async function handleCancel(id: string) {
    setCancellingId(id);
    setError(null);
    try {
      await timetableApi.cancelSubstitution(id);
      setNotice("Substitution cancelled.");
      await loadBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel substitution.");
    } finally {
      setCancellingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <header className="tt-hero">
        <div className="tt-hero-inner">
          <div>
            <div className="tt-eyebrow">Smart Coverage · Daily Substitutions</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Substitutions &amp; Teacher Self-Service
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Identify ranked, clash-free substitute teachers by subject match and daily/weekly load,
              record emergency cover changes, or view your personal teaching week.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 tt-no-print">
            <input
              type="date"
              aria-label="Substitution date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="rounded-xl border border-white/25 bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur-sm focus:outline-none"
            />
          </div>
        </div>
      </header>

      {/* Mode Tabs */}
      <div className="flex flex-wrap gap-2 tt-no-print">
        {directory.canManage ? (
          <button
            type="button"
            onClick={() => setTab("engine")}
            className={`tt-btn ${tab === "engine" ? "tt-btn-primary" : "tt-btn-secondary"}`}
          >
            Smart Substitute Finder
          </button>
        ) : null}
        <button
          type="button"
          onClick={() => setTab("log")}
          className={`tt-btn ${tab === "log" ? "tt-btn-primary" : "tt-btn-secondary"}`}
        >
          Daily Substitution Log ({substitutions.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("self")}
          className={`tt-btn ${tab === "self" ? "tt-btn-primary" : "tt-btn-secondary"}`}
        >
          My Teacher Timetable
        </button>
      </div>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}
      {sundaySelected && tab === "engine" ? (
        <InlineBanner
          tone="warning"
          message="Selected date falls on a Sunday. Choose a school day (Monday–Saturday) to run substitute matching."
        />
      ) : null}

      {/* TAB 1: Smart Substitute Finder & Emergency Cover */}
      {tab === "engine" && directory.canManage ? (
        <div className="flex flex-col gap-6">
          <TimetableCard className="p-5">
            <h2 className="text-base font-bold text-[#0f1e3c]">
              Find Ranked Substitute Teachers
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Ranks free teaching staff by same-subject affinity (+50), lowest daily load (+30), and
              lowest weekly load (+20), automatically excluding absent and busy teachers.
            </p>
            <form
              onSubmit={handleRunSuggestions}
              className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-4"
            >
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Academic Session
                <select
                  value={sessionId}
                  onChange={(e) => setSessionId(e.target.value)}
                  className="tt-select"
                >
                  {directory.sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Absent Teacher
                <select
                  value={absentStaffId}
                  onChange={(e) => setAbsentStaffId(e.target.value)}
                  className="tt-select"
                >
                  {directory.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Absence Reason (optional)
                <input
                  type="text"
                  maxLength={300}
                  placeholder="e.g. Medical leave, CBSE workshop"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="tt-input"
                />
              </label>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={suggesting || sundaySelected || !absentStaffId || !sessionId}
                  className="tt-btn tt-btn-primary w-full"
                >
                  {suggesting ? "Finding Substitutes…" : "Suggest Substitutes"}
                </button>
              </div>
            </form>
          </TimetableCard>

          {/* Ranked Results */}
          {suggestionResult ? (
            <div className="flex flex-col gap-4">
              {suggestionResult.slots.length === 0 ? (
                <EmptyState
                  title="No affected periods"
                  description={`No active classes are scheduled for ${teacherMap.get(suggestionResult.absent_staff_id) ?? "this teacher"} on ${weekdayLabel(suggestionResult.day_of_week)}.`}
                />
              ) : (
                suggestionResult.slots.map(({ slot, suggestions }) => {
                  const existingSub = activeAssignedBySlot.get(slot.id);
                  return (
                    <TimetableCard key={slot.id} className="p-5">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge tone="navy">
                            {weekdayShort(slot.day_of_week)} · Period {slot.period_no}
                          </StatusBadge>
                          <span className="text-sm font-bold text-[#0f1e3c]">
                            {sectionMap.get(slot.section_id) ?? "Section"} —{" "}
                            {subjectMap.get(slot.subject_id) ?? "Subject"}
                          </span>
                          {slot.room_label ? (
                            <span className="text-xs text-slate-500">Room {slot.room_label}</span>
                          ) : null}
                        </div>
                        {existingSub ? (
                          <StatusBadge tone="emerald">
                            Covered by {teacherMap.get(existingSub.substitute_staff_id) ?? "Assigned"}
                          </StatusBadge>
                        ) : (
                          <StatusBadge tone="amber">Needs Cover</StatusBadge>
                        )}
                      </div>

                      {suggestions.length === 0 ? (
                        <p className="text-sm text-slate-500">
                          No free teaching staff found for this period.
                        </p>
                      ) : (
                        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                          {suggestions.map((cand, rankIdx) => {
                            const key = `${slot.id}:${cand.staff_id}`;
                            return (
                              <div
                                key={cand.staff_id}
                                className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200 bg-white/90 p-3.5"
                              >
                                <div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-bold text-[#0f1e3c]">
                                      #{rankIdx + 1} {cand.full_name}
                                    </span>
                                    <StatusBadge tone={cand.teaches_subject ? "gold" : "slate"}>
                                      Score {cand.score}
                                    </StatusBadge>
                                  </div>
                                  <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-slate-600">
                                    <span>Today: {cand.daily_periods}p</span>
                                    <span>·</span>
                                    <span>Week: {cand.weekly_periods}p</span>
                                    {cand.teaches_subject ? (
                                      <>
                                        <span>·</span>
                                        <span className="font-semibold text-emerald-700">
                                          Same Subject
                                        </span>
                                      </>
                                    ) : null}
                                  </div>
                                  {cand.reasons.length > 0 ? (
                                    <p className="mt-1.5 text-[11px] text-slate-500">
                                      {cand.reasons.join(" · ")}
                                    </p>
                                  ) : null}
                                </div>
                                <button
                                  type="button"
                                  disabled={Boolean(existingSub) || assigningKey === key}
                                  onClick={() =>
                                    void handleAssign(
                                      slot.id,
                                      cand.staff_id,
                                      suggestionResult.absent_staff_id,
                                    )
                                  }
                                  className="tt-btn tt-btn-primary py-1.5 text-xs"
                                >
                                  {existingSub
                                    ? "Already Covered"
                                    : assigningKey === key
                                      ? "Assigning…"
                                      : "Assign Cover"}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </TimetableCard>
                  );
                })
              )}
            </div>
          ) : null}

          {/* Emergency Manual Override */}
          <TimetableCard className="p-5">
            <h2 className="text-base font-bold text-[#0f1e3c]">Emergency Manual Substitution</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Directly assign a substitute to any active timetable slot for {date}. Server-side clash
              detection still blocks double-booked teachers.
            </p>
            <form
              onSubmit={handleManualEmergencyAssign}
              className="mt-3 grid gap-3 md:grid-cols-3"
            >
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Timetable Slot
                <select
                  required
                  value={manualSlotId}
                  onChange={(e) => setManualSlotId(e.target.value)}
                  className="tt-select"
                >
                  <option value="">Select slot to cover…</option>
                  {slots.map((s) => (
                    <option key={s.id} value={s.id}>
                      {weekdayShort(s.day_of_week)} P{s.period_no} ·{" "}
                      {sectionMap.get(s.section_id) ?? "Section"} ·{" "}
                      {subjectMap.get(s.subject_id) ?? "Subject"} (
                      {teacherMap.get(s.staff_id) ?? "Teacher"})
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Substitute Teacher
                <select
                  required
                  value={manualSubStaffId}
                  onChange={(e) => setManualSubStaffId(e.target.value)}
                  className="tt-select"
                >
                  <option value="">Select substitute…</option>
                  {directory.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <div className="flex items-end">
                <button
                  type="submit"
                  disabled={!manualSlotId || !manualSubStaffId || Boolean(assigningKey)}
                  className="tt-btn tt-btn-gold w-full"
                >
                  Assign Emergency Cover
                </button>
              </div>
            </form>
          </TimetableCard>
        </div>
      ) : null}

      {/* TAB 2: Daily Substitution Log */}
      {tab === "log" ? (
        <TimetableCard className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Substitutions for {date}</h2>
              <p className="text-xs text-slate-500">
                Assigned, completed, and cancelled substitution records.
              </p>
            </div>
          </div>

          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading substitutions…</div>
          ) : substitutions.length === 0 ? (
            <EmptyState
              title="No substitutions recorded"
              description={`No substitution records exist for ${date}.`}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-4">Slot</th>
                    <th className="py-2.5 pr-4">Absent Teacher</th>
                    <th className="py-2.5 pr-4">Substitute</th>
                    <th className="py-2.5 pr-4">Reason</th>
                    <th className="py-2.5 pr-4">Status</th>
                    {directory.canManage ? <th className="py-2.5 text-right">Action</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {substitutions.map((sub) => {
                    const slot = slotMap.get(sub.timetable_slot_id);
                    const tone =
                      sub.status === "assigned"
                        ? "emerald"
                        : sub.status === "completed"
                          ? "navy"
                          : "slate";
                    return (
                      <tr key={sub.id}>
                        <td className="py-3 pr-4 text-xs">
                          {slot ? (
                            <>
                              <div className="font-bold text-[#0f1e3c]">
                                {weekdayShort(slot.day_of_week)} P{slot.period_no} ·{" "}
                                {sectionMap.get(slot.section_id) ?? "Section"}
                              </div>
                              <div className="text-slate-500">
                                {subjectMap.get(slot.subject_id) ?? "Subject"}
                              </div>
                            </>
                          ) : (
                            <span className="text-slate-500">Slot record</span>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-medium text-slate-700">
                          {teacherMap.get(sub.absent_staff_id) ?? "Teacher"}
                        </td>
                        <td className="py-3 pr-4 font-semibold text-[#0f1e3c]">
                          {teacherMap.get(sub.substitute_staff_id) ?? "Substitute"}
                        </td>
                        <td className="py-3 pr-4 text-xs text-slate-600">{sub.reason || "—"}</td>
                        <td className="py-3 pr-4">
                          <StatusBadge tone={tone}>{sub.status}</StatusBadge>
                        </td>
                        {directory.canManage ? (
                          <td className="py-3 text-right">
                            {sub.status === "assigned" ? (
                              <button
                                type="button"
                                disabled={cancellingId === sub.id}
                                onClick={() => void handleCancel(sub.id)}
                                className="tt-btn tt-btn-danger py-1 text-xs"
                              >
                                {cancellingId === sub.id ? "Cancelling…" : "Cancel"}
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </TimetableCard>
      ) : null}

      {/* TAB 3: Teacher Self-Service Timetable (/api/v1/teacher/timetable) */}
      {tab === "self" ? (
        <div className="flex flex-col gap-5">
          {selfError ? (
            <InlineBanner tone="info" message={selfError} />
          ) : !selfTimetable ? (
            <TimetableCard className="p-8 text-center text-sm text-slate-500">
              Loading your weekly teaching schedule…
            </TimetableCard>
          ) : (
            <>
              <TimetableCard className="p-5">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-[#0f1e3c]">
                      My Weekly Timetable (Week of {selfTimetable.week_start})
                    </h2>
                    <p className="text-xs text-slate-500">
                      {selfTimetable.slots.length} regular periods ·{" "}
                      {selfTimetable.cover_given.length} cover periods assigned ·{" "}
                      {selfTimetable.covered_by_other.length} covered by colleagues
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="tt-btn tt-btn-secondary tt-no-print"
                  >
                    🖨 Print My Schedule
                  </button>
                </div>

                <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {WEEKDAYS.map((w) => {
                    const daySlots = selfTimetable.slots
                      .filter((s) => s.day_of_week === w.day)
                      .sort((a, b) => a.period_no - b.period_no);
                    return (
                      <div
                        key={w.day}
                        className="rounded-xl border border-slate-200 bg-white/85 p-3.5"
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-sm font-bold text-[#0f1e3c]">{w.label}</span>
                          <StatusBadge tone="navy">{daySlots.length} periods</StatusBadge>
                        </div>
                        {daySlots.length === 0 ? (
                          <p className="text-xs text-slate-400">No regular classes scheduled.</p>
                        ) : (
                          <ul className="flex flex-col gap-1.5">
                            {daySlots.map((s) => (
                              <li
                                key={s.slot_id}
                                className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs"
                              >
                                <span className="font-bold text-[#0f1e3c]">P{s.period_no}</span> ·{" "}
                                <span className="font-semibold">{s.subject}</span> — {s.section}
                                {s.room ? (
                                  <span className="ml-1 text-slate-500">({s.room})</span>
                                ) : null}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              </TimetableCard>

              <div className="grid gap-5 md:grid-cols-2">
                <TimetableCard className="p-5">
                  <h3 className="text-sm font-bold text-[#0f1e3c]">Cover Periods I Am Taking</h3>
                  {selfTimetable.cover_given.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      No substitution cover assigned to you this week.
                    </p>
                  ) : (
                    <ul className="mt-3 flex flex-col gap-2">
                      {selfTimetable.cover_given.map((c, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs"
                        >
                          <span className="font-bold text-amber-900">
                            {c.date} · P{c.period_no}
                          </span>{" "}
                          — {c.section} ({c.subject})
                        </li>
                      ))}
                    </ul>
                  )}
                </TimetableCard>

                <TimetableCard className="p-5">
                  <h3 className="text-sm font-bold text-[#0f1e3c]">
                    My Classes Covered by Colleagues
                  </h3>
                  {selfTimetable.covered_by_other.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">
                      None of your classes are marked for substitution this week.
                    </p>
                  ) : (
                    <ul className="mt-3 flex flex-col gap-2">
                      {selfTimetable.covered_by_other.map((c, i) => (
                        <li
                          key={i}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                        >
                          <span className="font-bold text-[#0f1e3c]">
                            {c.date} · P{c.period_no}
                          </span>{" "}
                          covered by <span className="font-semibold">{c.substitute}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </TimetableCard>
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
