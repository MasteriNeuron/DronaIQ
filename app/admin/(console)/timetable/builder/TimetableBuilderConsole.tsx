"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TimetableDirectory } from "../_lib/directory";
import {
  WEEKDAYS,
  detectClientConflicts,
  timetableApi,
  weekdayLabel,
  type BellPeriod,
  type BellSchedule,
  type TimetableSlot,
} from "../_lib/api";

const SLOT_TONES = [
  { card: "bg-blue-50 border-blue-200", title: "text-blue-900" },
  { card: "bg-emerald-50 border-emerald-200", title: "text-emerald-900" },
  { card: "bg-amber-50 border-amber-200", title: "text-amber-900" },
  { card: "bg-purple-50 border-purple-200", title: "text-purple-900" },
  { card: "bg-rose-50 border-rose-200", title: "text-rose-900" },
  { card: "bg-cyan-50 border-cyan-200", title: "text-cyan-900" },
] as const;

function slotTone(subjectId: string) {
  let h = 0;
  for (let i = 0; i < subjectId.length; i++) h = (h * 31 + subjectId.charCodeAt(i)) >>> 0;
  return SLOT_TONES[h % SLOT_TONES.length]!;
}
import {
  EmptyState,
  InlineBanner,
  ModalDialog,
  StatusBadge,
  TimetableCard,
} from "../_components/TimetableUI";

type ViewPerspective = "section" | "teacher" | "room";
type CalendarMode = "weekly" | "daily";

interface SlotDraft {
  id?: string;
  section_id: string;
  subject_id: string;
  staff_id: string;
  day_of_week: number;
  period_no: number;
  room_label: string;
  is_active: boolean;
}

const FALLBACK_PERIODS: BellPeriod[] = Array.from({ length: 8 }, (_, idx) => ({
  period_no: idx + 1,
  label: `Period ${idx + 1}`,
  kind: "class",
  start_time: "",
  end_time: "",
}));

export function TimetableBuilderConsole({ directory }: { directory: TimetableDirectory }) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [perspective, setPerspective] = useState<ViewPerspective>("section");
  const [calendarMode, setCalendarMode] = useState<CalendarMode>("weekly");
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [selectedSectionId, setSelectedSectionId] = useState(directory.sections[0]?.id ?? "");
  const [selectedTeacherId, setSelectedTeacherId] = useState(directory.teachers[0]?.id ?? "");
  const [selectedRoom, setSelectedRoom] = useState<string>("");

  const [allSlots, setAllSlots] = useState<TimetableSlot[]>([]);
  const [bellSchedules, setBellSchedules] = useState<BellSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Drag-and-drop state
  const [draggingSlotId, setDraggingSlotId] = useState<string | null>(null);
  const [dragOverCell, setDragOverCell] = useState<{ day: number; period: number } | null>(null);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [draft, setDraft] = useState<SlotDraft | null>(null);
  const [saving, setSaving] = useState(false);

  const sectionMap = useMemo(
    () => new Map(directory.sections.map((s) => [s.id, s])),
    [directory.sections],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s])),
    [directory.subjects],
  );
  const teacherMap = useMemo(
    () => new Map(directory.teachers.map((t) => [t.id, t])),
    [directory.teachers],
  );

  const fetchTimetable = useCallback(async () => {
    if (!sessionId) {
      return { slots: [] as TimetableSlot[], bells: [] as BellSchedule[] };
    }
    const [slotsRes, bellRes] = await Promise.all([
      timetableApi.listSlots({ academic_session_id: sessionId }),
      timetableApi.listBellSchedules(),
    ]);
    return {
      slots: (slotsRes.items ?? []).filter((s) => s.is_active),
      bells: bellRes.items ?? [],
    };
  }, [sessionId]);

  const loadTimetable = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTimetable();
      setAllSlots(res.slots);
      setBellSchedules(res.bells);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load timetable grid.");
    } finally {
      setLoading(false);
    }
  }, [fetchTimetable]);

  useEffect(() => {
    let active = true;
    fetchTimetable()
      .then((res) => {
        if (!active) return;
        setAllSlots(res.slots);
        setBellSchedules(res.bells);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load timetable grid.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchTimetable]);

  // Distinct rooms from active slots + section default rooms
  const rooms = useMemo(() => {
    const set = new Set<string>();
    for (const s of allSlots) {
      if (s.room_label?.trim()) set.add(s.room_label.trim());
    }
    for (const sec of directory.sections) {
      if (sec.room_label?.trim()) set.add(sec.room_label.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [allSlots, directory.sections]);

  const effectiveRoom = selectedRoom || rooms[0] || "";

  // Pick matching active bell schedule (wing-specific for section view if available)
  const activeBellPeriods = useMemo(() => {
    const secWing = perspective === "section" ? sectionMap.get(selectedSectionId)?.wing_id : null;
    const active = bellSchedules.filter((b) => b.is_active);
    const matched =
      (secWing ? active.find((b) => b.wing_id === secWing) : null) ??
      active.find((b) => !b.wing_id) ??
      active[0];
    return matched && matched.periods_json.length > 0 ? matched.periods_json : FALLBACK_PERIODS;
  }, [bellSchedules, perspective, selectedSectionId, sectionMap]);

  // Filter slots for the current perspective
  const visibleSlots = useMemo(() => {
    if (perspective === "section") {
      return allSlots.filter((s) => s.section_id === selectedSectionId);
    }
    if (perspective === "teacher") {
      return allSlots.filter((s) => s.staff_id === selectedTeacherId);
    }
    if (perspective === "room" && effectiveRoom) {
      return allSlots.filter(
        (s) => s.room_label?.trim().toLowerCase() === effectiveRoom.toLowerCase(),
      );
    }
    return [];
  }, [allSlots, perspective, selectedSectionId, selectedTeacherId, effectiveRoom]);

  const draggingSlot = useMemo(
    () => (draggingSlotId ? allSlots.find((s) => s.id === draggingSlotId) ?? null : null),
    [draggingSlotId, allSlots],
  );

  const visibleDays = useMemo(
    () => (calendarMode === "daily" ? WEEKDAYS.filter((w) => w.day === selectedDay) : WEEKDAYS),
    [calendarMode, selectedDay],
  );

  // Live conflict check for modal draft
  const draftConflicts = useMemo(() => {
    if (!draft || !sessionId) return [];
    return detectClientConflicts(allSlots, {
      id: draft.id,
      academic_session_id: sessionId,
      section_id: draft.section_id,
      subject_id: draft.subject_id,
      staff_id: draft.staff_id,
      day_of_week: draft.day_of_week,
      period_no: draft.period_no,
      room_label: draft.room_label.trim() || null,
      is_active: draft.is_active,
    });
  }, [draft, allSlots, sessionId]);

  function openCreateModal(day: number, periodNo: number) {
    if (!directory.canManage) return;
    const sec = sectionMap.get(selectedSectionId);
    setDraft({
      section_id: perspective === "section" ? selectedSectionId : directory.sections[0]?.id ?? "",
      subject_id: directory.subjects[0]?.id ?? "",
      staff_id: perspective === "teacher" ? selectedTeacherId : directory.teachers[0]?.id ?? "",
      day_of_week: day,
      period_no: Math.min(12, Math.max(1, periodNo)),
      room_label: perspective === "room" ? effectiveRoom : sec?.room_label ?? "",
      is_active: true,
    });
    setModalOpen(true);
  }

  function openEditModal(slot: TimetableSlot) {
    if (!directory.canManage) return;
    setDraft({
      id: slot.id,
      section_id: slot.section_id,
      subject_id: slot.subject_id,
      staff_id: slot.staff_id,
      day_of_week: slot.day_of_week,
      period_no: slot.period_no,
      room_label: slot.room_label ?? "",
      is_active: slot.is_active,
    });
    setModalOpen(true);
  }

  async function handleSaveSlot(e: React.FormEvent) {
    e.preventDefault();
    if (!draft || !sessionId) return;
    setSaving(true);
    setError(null);
    try {
      if (draft.id) {
        await timetableApi.updateSlot(draft.id, {
          subject_id: draft.subject_id,
          staff_id: draft.staff_id,
          day_of_week: draft.day_of_week,
          period_no: draft.period_no,
          room_label: draft.room_label.trim() || null,
          is_active: draft.is_active,
        });
        setNotice("Timetable slot updated.");
      } else {
        await timetableApi.createSlot({
          academic_session_id: sessionId,
          section_id: draft.section_id,
          subject_id: draft.subject_id,
          staff_id: draft.staff_id,
          day_of_week: draft.day_of_week,
          period_no: draft.period_no,
          room_label: draft.room_label.trim() || null,
          is_active: draft.is_active,
        });
        setNotice("Timetable slot created.");
      }
      setModalOpen(false);
      setDraft(null);
      await loadTimetable();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save timetable slot.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteSlot() {
    if (!draft?.id) return;
    setSaving(true);
    setError(null);
    try {
      await timetableApi.deleteSlot(draft.id);
      setModalOpen(false);
      setDraft(null);
      setNotice("Timetable slot removed.");
      await loadTimetable();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove slot.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDropOnCell(day: number, periodNo: number) {
    setDragOverCell(null);
    if (!draggingSlot || !directory.canManage) {
      setDraggingSlotId(null);
      return;
    }
    if (draggingSlot.day_of_week === day && draggingSlot.period_no === periodNo) {
      setDraggingSlotId(null);
      return;
    }

    const candidateConflicts = detectClientConflicts(allSlots, {
      ...draggingSlot,
      day_of_week: day,
      period_no: periodNo,
    });
    if (candidateConflicts.length > 0) {
      setError(candidateConflicts.map((c) => c.message).join(" "));
      setDraggingSlotId(null);
      return;
    }

    setError(null);
    try {
      await timetableApi.updateSlot(draggingSlot.id, {
        day_of_week: day,
        period_no: periodNo,
      });
      setNotice(
        `Moved ${subjectMap.get(draggingSlot.subject_id)?.name ?? "class"} to ${weekdayLabel(day)}, Period ${periodNo}.`,
      );
      await loadTimetable();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Move blocked by scheduling conflict.");
    } finally {
      setDraggingSlotId(null);
    }
  }

  const activeTitle =
    perspective === "section"
      ? sectionMap.get(selectedSectionId)?.display_label ?? "Select Section"
      : perspective === "teacher"
        ? teacherMap.get(selectedTeacherId)?.full_name ?? "Select Teacher"
        : effectiveRoom || "Select Room";

  return (
    <div className="flex flex-col gap-5">
      {/* Header */}
      <header className="tt-hero">
        <div className="tt-hero-inner">
          <div>
            <div className="tt-eyebrow">Interactive Grid · Live Conflict Guard</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Timetable Builder — {activeTitle}
            </h1>
            <p className="mt-1 text-sm text-slate-200">
              {directory.canManage
                ? "Drag any class card to reschedule across days or periods. Section, teacher, and classroom double-bookings are validated live."
                : "Read-only weekly and daily timetable view."}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 tt-no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="tt-btn tt-btn-secondary"
            >
              🖨 Print Timetable
            </button>
            {directory.canManage ? (
              <button
                type="button"
                onClick={() => openCreateModal(calendarMode === "daily" ? selectedDay : 1, 1)}
                className="tt-btn tt-btn-gold"
              >
                + Assign Slot
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {/* Filter Bar */}
      <TimetableCard className="p-4 tt-no-print">
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Session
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

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            View By
            <select
              value={perspective}
              onChange={(e) => setPerspective(e.target.value as ViewPerspective)}
              className="tt-select"
            >
              <option value="section">Class &amp; Section</option>
              <option value="teacher">Teacher Schedule</option>
              <option value="room">Classroom / Lab</option>
            </select>
          </label>

          {perspective === "section" ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Section
              <select
                value={selectedSectionId}
                onChange={(e) => setSelectedSectionId(e.target.value)}
                className="tt-select"
              >
                {directory.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.display_label}
                  </option>
                ))}
              </select>
            </label>
          ) : perspective === "teacher" ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Teacher
              <select
                value={selectedTeacherId}
                onChange={(e) => setSelectedTeacherId(e.target.value)}
                className="tt-select"
              >
                {directory.teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.full_name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Classroom / Lab
              <select
                value={effectiveRoom}
                onChange={(e) => setSelectedRoom(e.target.value)}
                className="tt-select"
              >
                {rooms.length === 0 ? (
                  <option value="">No rooms assigned yet</option>
                ) : (
                  rooms.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))
                )}
              </select>
            </label>
          )}

          <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
            Calendar Mode
            <select
              value={calendarMode}
              onChange={(e) => setCalendarMode(e.target.value as CalendarMode)}
              className="tt-select"
            >
              <option value="weekly">Weekly (Mon – Sat)</option>
              <option value="daily">Daily Focus</option>
            </select>
          </label>

          {calendarMode === "daily" ? (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600">
              Day of Week
              <select
                value={selectedDay}
                onChange={(e) => setSelectedDay(Number(e.target.value))}
                className="tt-select"
              >
                {WEEKDAYS.map((w) => (
                  <option key={w.day} value={w.day}>
                    {w.label}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className="flex flex-col justify-end">
              <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <strong className="text-[#0f1e3c]">{visibleSlots.length}</strong> periods shown
              </div>
            </div>
          )}
        </div>
      </TimetableCard>

      {/* Weekly / Daily Timetable Matrix */}
      {loading ? (
        <TimetableCard className="p-10 text-center text-sm text-slate-500">
          Loading timetable matrix…
        </TimetableCard>
      ) : directory.sections.length === 0 ? (
        <EmptyState
          title="No sections available"
          description="Create classes and sections in Academic Management (M5) before scheduling timetable slots."
        />
      ) : (
        <div className="tt-grid-wrap">
          <table className="tt-grid-table">
            <thead>
              <tr>
                <th className="tt-period-col">Period</th>
                {visibleDays.map((w) => (
                  <th key={w.day}>{w.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {activeBellPeriods.map((period) => {
                if (period.kind !== "class") {
                  return (
                    <tr key={`nonclass-${period.period_no}`} className="tt-break-row">
                      <td className="tt-period-col text-left">
                        <div className="font-bold text-[#0f1e3c]">{period.label}</div>
                        {period.start_time ? (
                          <div className="text-[11px] font-normal text-slate-500">
                            {period.start_time} – {period.end_time}
                          </div>
                        ) : null}
                      </td>
                      <td colSpan={visibleDays.length}>
                        {period.label} ({period.kind.toUpperCase()})
                        {period.start_time ? ` · ${period.start_time} – ${period.end_time}` : ""}
                      </td>
                    </tr>
                  );
                }

                // Class period row (note: M7 timetable_slots.period_no is 1..12)
                if (period.period_no > 12) return null;

                return (
                  <tr key={`p-${period.period_no}`}>
                    <td className="tt-period-col">
                      <div className="text-xs font-bold text-[#0f1e3c]">{period.label}</div>
                      <div className="text-[11px] text-slate-500">P{period.period_no}</div>
                      {period.start_time ? (
                        <div className="mt-0.5 text-[11px] font-medium text-slate-500">
                          {period.start_time} – {period.end_time}
                        </div>
                      ) : null}
                    </td>

                    {visibleDays.map((w) => {
                      const cellSlots = visibleSlots.filter(
                        (s) => s.day_of_week === w.day && s.period_no === period.period_no,
                      );
                      const isOver =
                        dragOverCell?.day === w.day && dragOverCell?.period === period.period_no;
                      const dragHasConflict =
                        isOver && draggingSlot
                          ? detectClientConflicts(allSlots, {
                              ...draggingSlot,
                              day_of_week: w.day,
                              period_no: period.period_no,
                            }).length > 0
                          : false;

                      return (
                        <td key={`${w.day}-${period.period_no}`}>
                          <div
                            className="tt-drop-cell"
                            data-drag-over={isOver && !dragHasConflict ? "true" : "false"}
                            data-drag-conflict={dragHasConflict ? "true" : "false"}
                            onDragOver={(e) => {
                              if (!directory.canManage) return;
                              e.preventDefault();
                              setDragOverCell({ day: w.day, period: period.period_no });
                            }}
                            onDragLeave={() => {
                              if (isOver) setDragOverCell(null);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              void handleDropOnCell(w.day, period.period_no);
                            }}
                          >
                            {cellSlots.map((slot) => {
                              const subj = subjectMap.get(slot.subject_id);
                              const teacher = teacherMap.get(slot.staff_id);
                              const sec = sectionMap.get(slot.section_id);
                              const tone = slotTone(slot.subject_id);

                              return (
                                <div
                                  key={slot.id}
                                  draggable={directory.canManage}
                                  onDragStart={() => setDraggingSlotId(slot.id)}
                                  onDragEnd={() => {
                                    setDraggingSlotId(null);
                                    setDragOverCell(null);
                                  }}
                                  onClick={() => openEditModal(slot)}
                                  role={directory.canManage ? "button" : undefined}
                                  tabIndex={directory.canManage ? 0 : undefined}
                                  onKeyDown={(e) => {
                                    if (directory.canManage && (e.key === "Enter" || e.key === " ")) {
                                      e.preventDefault();
                                      openEditModal(slot);
                                    }
                                  }}
                                  className={`tt-slot-card border ${tone.card}`}
                                >
                                  <div className={`text-xs font-bold leading-snug ${tone.title}`}>
                                    {subj?.name ?? "Subject"}
                                  </div>
                                  <div className="text-[11px] font-medium text-slate-700">
                                    {perspective === "teacher"
                                      ? sec?.display_label ?? "Section"
                                      : teacher?.full_name ?? "Teacher"}
                                  </div>
                                  {perspective === "room" ? (
                                    <div className="text-[11px] text-slate-600">
                                      {sec?.display_label ?? "Section"}
                                    </div>
                                  ) : slot.room_label ? (
                                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                                      Room {slot.room_label}
                                    </div>
                                  ) : null}
                                </div>
                              );
                            })}

                            {cellSlots.length === 0 && directory.canManage ? (
                              <button
                                type="button"
                                onClick={() => openCreateModal(w.day, period.period_no)}
                                className="tt-slot-add-btn tt-no-print"
                              >
                                + Add
                              </button>
                            ) : null}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create / Edit Slot Modal */}
      <ModalDialog
        open={modalOpen && Boolean(draft)}
        title={draft?.id ? "Edit Timetable Slot" : "Assign Timetable Slot"}
        subtitle="Conflicts with section, teacher, and classroom bookings are checked immediately."
        onClose={() => {
          setModalOpen(false);
          setDraft(null);
        }}
      >
        {draft ? (
          <form onSubmit={handleSaveSlot} className="flex flex-col gap-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Section
                <select
                  value={draft.section_id}
                  disabled={Boolean(draft.id)}
                  onChange={(e) => setDraft({ ...draft, section_id: e.target.value })}
                  className="tt-select"
                >
                  {directory.sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.display_label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Subject
                <select
                  value={draft.subject_id}
                  onChange={(e) => setDraft({ ...draft, subject_id: e.target.value })}
                  className="tt-select"
                >
                  {directory.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} {s.code ? `(${s.code})` : ""}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Teacher
                <select
                  value={draft.staff_id}
                  onChange={(e) => setDraft({ ...draft, staff_id: e.target.value })}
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
                Classroom / Lab (optional)
                <input
                  type="text"
                  maxLength={60}
                  placeholder="e.g. Lab-2, Room 204"
                  value={draft.room_label}
                  onChange={(e) => setDraft({ ...draft, room_label: e.target.value })}
                  className="tt-input"
                />
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Day of Week
                <select
                  value={draft.day_of_week}
                  onChange={(e) => setDraft({ ...draft, day_of_week: Number(e.target.value) })}
                  className="tt-select"
                >
                  {WEEKDAYS.map((w) => (
                    <option key={w.day} value={w.day}>
                      {w.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Period Number (1–12)
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={draft.period_no}
                  onChange={(e) => setDraft({ ...draft, period_no: Number(e.target.value) })}
                  className="tt-input"
                />
              </label>
            </div>

            {draftConflicts.length > 0 ? (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                <div className="mb-1 flex items-center gap-2 font-bold">
                  <StatusBadge tone="rose">Conflict Detected</StatusBadge>
                  <span>Double-booking prevented</span>
                </div>
                <ul className="list-disc pl-4">
                  {draftConflicts.map((c, idx) => (
                    <li key={idx}>{c.message}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
                ✓ No section, teacher, or classroom conflicts detected for this slot.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              {draft.id ? (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleDeleteSlot()}
                  className="tt-btn tt-btn-danger"
                >
                  Remove Slot
                </button>
              ) : (
                <span />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setModalOpen(false);
                    setDraft(null);
                  }}
                  className="tt-btn tt-btn-secondary"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || draftConflicts.length > 0}
                  className="tt-btn tt-btn-primary"
                >
                  {saving ? "Saving…" : draft.id ? "Update Slot" : "Create Slot"}
                </button>
              </div>
            </div>
          </form>
        ) : null}
      </ModalDialog>
    </div>
  );
}
