"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { TimetableDirectory } from "./_lib/directory";
import {
  timetableApi,
  todayYmd,
  validateBellPeriods,
  weekdayShort,
  type BellPeriod,
  type BellPeriodKind,
  type BellSchedule,
  type SubstitutionItem,
  type TeacherWorkloadItem,
  type TimetableSlot,
} from "./_lib/api";
import {
  EmptyState,
  InlineBanner,
  KpiTile,
  ModalDialog,
  StatusBadge,
  TimetableCard,
} from "./_components/TimetableUI";

const DEFAULT_PERIODS: BellPeriod[] = [
  { period_no: 1, label: "Assembly", kind: "assembly", start_time: "08:00", end_time: "08:20" },
  { period_no: 2, label: "Period 1", kind: "class", start_time: "08:20", end_time: "09:05" },
  { period_no: 3, label: "Period 2", kind: "class", start_time: "09:05", end_time: "09:50" },
  { period_no: 4, label: "Short Break", kind: "break", start_time: "09:50", end_time: "10:10" },
  { period_no: 5, label: "Period 3", kind: "class", start_time: "10:10", end_time: "10:55" },
  { period_no: 6, label: "Period 4", kind: "class", start_time: "10:55", end_time: "11:40" },
  { period_no: 7, label: "Lunch Break", kind: "lunch", start_time: "11:40", end_time: "12:15" },
  { period_no: 8, label: "Period 5", kind: "class", start_time: "12:15", end_time: "13:00" },
];

export function TimetableOverviewConsole({ directory }: { directory: TimetableDirectory }) {
  const [sessionId, setSessionId] = useState(directory.defaultSessionId);
  const [schedules, setSchedules] = useState<BellSchedule[]>([]);
  const [slots, setSlots] = useState<TimetableSlot[]>([]);
  const [workload, setWorkload] = useState<TeacherWorkloadItem[]>([]);
  const [todaySubs, setTodaySubs] = useState<SubstitutionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Bell Schedule creation modal
  const [bellModalOpen, setBellModalOpen] = useState(false);
  const [bellName, setBellName] = useState("");
  const [bellWingId, setBellWingId] = useState<string>("");
  const [bellActive, setBellActive] = useState(true);
  const [bellPeriods, setBellPeriods] = useState<BellPeriod[]>(DEFAULT_PERIODS);
  const [savingBell, setSavingBell] = useState(false);

  const today = useMemo(() => todayYmd(), []);

  const teacherNameMap = useMemo(
    () => new Map(directory.teachers.map((t) => [t.id, t.full_name])),
    [directory.teachers],
  );
  const wingNameMap = useMemo(
    () => new Map(directory.wings.map((w) => [w.id, w.name])),
    [directory.wings],
  );
  const sectionMap = useMemo(
    () => new Map(directory.sections.map((s) => [s.id, s.display_label])),
    [directory.sections],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );

  const fetchOverview = useCallback(async () => {
    if (!sessionId) {
      return {
        schedules: [] as BellSchedule[],
        slots: [] as TimetableSlot[],
        subs: [] as SubstitutionItem[],
        workload: [] as TeacherWorkloadItem[],
      };
    }
    const [bellRes, slotsRes, subsRes, workloadRes] = await Promise.all([
      timetableApi.listBellSchedules(),
      timetableApi.listSlots({ academic_session_id: sessionId }),
      timetableApi.listSubstitutions({ date: today }).catch(() => ({ items: [] as SubstitutionItem[] })),
      directory.canManage
        ? timetableApi.getWorkload(sessionId).catch(() => ({ items: [] as TeacherWorkloadItem[] }))
        : Promise.resolve({ items: [] as TeacherWorkloadItem[] }),
    ]);
    return {
      schedules: bellRes.items ?? [],
      slots: (slotsRes.items ?? []).filter((s) => s.is_active),
      subs: subsRes.items ?? [],
      workload: workloadRes.items ?? [],
    };
  }, [sessionId, today, directory.canManage]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOverview();
      setSchedules(res.schedules);
      setSlots(res.slots);
      setTodaySubs(res.subs);
      setWorkload(res.workload);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load timetable overview.");
    } finally {
      setLoading(false);
    }
  }, [fetchOverview]);

  useEffect(() => {
    let active = true;
    fetchOverview()
      .then((res) => {
        if (!active) return;
        setSchedules(res.schedules);
        setSlots(res.slots);
        setTodaySubs(res.subs);
        setWorkload(res.workload);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load timetable overview.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchOverview]);

  const activeSectionsCount = useMemo(
    () => new Set(slots.map((s) => s.section_id)).size,
    [slots],
  );
  const activeTeachersCount = useMemo(
    () => new Set(slots.map((s) => s.staff_id)).size,
    [slots],
  );
  const overloadedTeachers = useMemo(
    () => workload.filter((w) => w.is_overloaded),
    [workload],
  );
  const activeTodaySubs = useMemo(
    () => todaySubs.filter((s) => s.status !== "cancelled"),
    [todaySubs],
  );
  const slotById = useMemo(() => new Map(slots.map((s) => [s.id, s])), [slots]);

  const bellValidation = useMemo(() => validateBellPeriods(bellPeriods), [bellPeriods]);

  function addBellPeriod() {
    if (bellPeriods.length >= 15) return;
    const last = bellPeriods[bellPeriods.length - 1];
    const nextNo = last ? Math.min(15, last.period_no + 1) : 1;
    const start = last ? last.end_time : "08:00";
    const [h, m] = start.split(":").map(Number);
    const total = (h ?? 8) * 60 + (m ?? 0) + 45;
    const endH = String(Math.min(23, Math.floor(total / 60))).padStart(2, "0");
    const endM = String(total % 60).padStart(2, "0");
    setBellPeriods([
      ...bellPeriods,
      {
        period_no: nextNo,
        label: `Period ${nextNo}`,
        kind: "class",
        start_time: start,
        end_time: `${endH}:${endM}`,
      },
    ]);
  }

  function updateBellPeriod(index: number, patch: Partial<BellPeriod>) {
    setBellPeriods((prev) => prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  function removeBellPeriod(index: number) {
    setBellPeriods((prev) => prev.filter((_, idx) => idx !== index));
  }

  async function handleSaveBellSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!bellValidation.valid) return;
    setSavingBell(true);
    setError(null);
    try {
      await timetableApi.createBellSchedule({
        name: bellName.trim(),
        wing_id: bellWingId || null,
        is_active: bellActive,
        periods_json: bellPeriods,
      });
      setBellModalOpen(false);
      setBellName("");
      setBellWingId("");
      setNotice("Bell schedule saved successfully.");
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save bell schedule.");
    } finally {
      setSavingBell(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Hero */}
      <header className="tt-hero">
        <div className="tt-hero-inner">
          <div>
            <div className="tt-eyebrow">M7 · Timetable &amp; Substitution</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Timetable Command Centre
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Configure non-overlapping bell schedules, build conflict-free class timetables, monitor
              teacher workload limits, and cover daily absences for {directory.tenantName}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 tt-no-print">
            <select
              aria-label="Academic session"
              value={sessionId}
              onChange={(e) => setSessionId(e.target.value)}
              className="rounded-xl border border-white/25 bg-white/15 px-3 py-2 text-sm font-semibold text-white backdrop-blur-sm focus:outline-none"
            >
              {directory.sessions.length === 0 ? (
                <option value="" className="text-slate-900">
                  No academic sessions
                </option>
              ) : (
                directory.sessions.map((s) => (
                  <option key={s.id} value={s.id} className="text-slate-900">
                    {s.name} {s.is_current ? "(Current)" : ""}
                  </option>
                ))
              )}
            </select>
            {directory.canManage ? (
              <button
                type="button"
                onClick={() => setBellModalOpen(true)}
                className="tt-btn tt-btn-gold"
              >
                + New Bell Schedule
              </button>
            ) : null}
            <Link href="/admin/timetable/builder" className="tt-btn tt-btn-secondary">
              Open Drag-and-Drop Builder →
            </Link>
          </div>
        </div>
      </header>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {/* KPI Strip */}
      <div className="tt-kpi-grid">
        <KpiTile
          label="Active Timetable Slots"
          value={loading ? "…" : slots.length}
          hint={`${activeSectionsCount} of ${directory.sections.length} sections scheduled`}
          tone="navy"
        />
        <KpiTile
          label="Bell Schedules"
          value={loading ? "…" : schedules.filter((b) => b.is_active).length}
          hint={`${schedules.length} total configured`}
          tone="gold"
        />
        <KpiTile
          label="Today's Substitutions"
          value={loading ? "…" : activeTodaySubs.length}
          hint={`Active covers for ${today}`}
          tone="emerald"
        />
        <KpiTile
          label="Workload Alerts"
          value={loading ? "…" : overloadedTeachers.length}
          hint={`${activeTeachersCount} teachers scheduled this session`}
          tone={overloadedTeachers.length > 0 ? "rose" : "emerald"}
        />
      </div>

      {/* Main Two-Column Content */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Bell Schedules Card (2 cols) */}
        <TimetableCard className="p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Bell Schedules &amp; Period Windows</h2>
              <p className="text-xs text-slate-500">
                School-wide and wing-specific bell timings validated for zero overlap.
              </p>
            </div>
            {directory.canManage ? (
              <button
                type="button"
                onClick={() => setBellModalOpen(true)}
                className="tt-btn tt-btn-primary text-xs"
              >
                + Add Schedule
              </button>
            ) : null}
          </div>

          {loading ? (
            <div className="py-8 text-center text-sm text-slate-500">Loading bell schedules…</div>
          ) : schedules.length === 0 ? (
            <EmptyState
              title="No bell schedules configured"
              description="Define period timings (classes, assembly, breaks, and lunch) to anchor the weekly timetable grid."
              action={
                directory.canManage ? (
                  <button
                    type="button"
                    onClick={() => setBellModalOpen(true)}
                    className="tt-btn tt-btn-primary"
                  >
                    Create First Bell Schedule
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="flex flex-col gap-4">
              {schedules.map((bs) => (
                <div
                  key={bs.id}
                  className="rounded-xl border border-slate-200/80 bg-white/80 p-4 transition hover:border-slate-300"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[#0f1e3c]">{bs.name}</h3>
                      <StatusBadge tone={bs.is_active ? "emerald" : "slate"}>
                        {bs.is_active ? "Active" : "Inactive"}
                      </StatusBadge>
                      <StatusBadge tone="navy">
                        {bs.wing_id ? wingNameMap.get(bs.wing_id) ?? "Wing Schedule" : "School-wide"}
                      </StatusBadge>
                    </div>
                    <span className="text-xs font-medium text-slate-500">
                      {bs.periods_json.length} periods
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {bs.periods_json.map((p) => (
                      <div
                        key={`${bs.id}-${p.period_no}`}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                          p.kind === "class"
                            ? "border-slate-200 bg-slate-50/80 text-slate-800"
                            : "border-amber-200 bg-amber-50/80 text-amber-900"
                        }`}
                      >
                        <div className="font-semibold">
                          P{p.period_no} · {p.label}
                        </div>
                        <div className="text-[11px] opacity-80">
                          {p.start_time} – {p.end_time}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TimetableCard>

        {/* Right Column: Today's Substitutions + Overload Alerts */}
        <div className="flex flex-col gap-6">
          <TimetableCard className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0f1e3c]">Today&apos;s Substitutions</h2>
              <Link
                href="/admin/timetable/substitutions"
                className="text-xs font-semibold text-[#9c7216] hover:underline"
              >
                Manage →
              </Link>
            </div>
            {activeTodaySubs.length === 0 ? (
              <p className="text-sm text-slate-500">
                No active substitutions assigned for {today}.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {activeTodaySubs.slice(0, 6).map((sub) => {
                  const slot = slotById.get(sub.timetable_slot_id);
                  return (
                    <li
                      key={sub.id}
                      className="rounded-xl border border-slate-200 bg-white/85 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0f1e3c]">
                          {teacherNameMap.get(sub.substitute_staff_id) ?? "Substitute"}
                        </span>
                        <StatusBadge tone="emerald">Assigned</StatusBadge>
                      </div>
                      <div className="mt-1 text-slate-600">
                        Covering for{" "}
                        <span className="font-medium">
                          {teacherNameMap.get(sub.absent_staff_id) ?? "Absent Teacher"}
                        </span>
                      </div>
                      {slot ? (
                        <div className="mt-1 text-[11px] text-slate-500">
                          {weekdayShort(slot.day_of_week)} P{slot.period_no} ·{" "}
                          {sectionMap.get(slot.section_id) ?? "Section"} ·{" "}
                          {subjectMap.get(slot.subject_id) ?? "Subject"}
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </TimetableCard>

          <TimetableCard className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-[#0f1e3c]">Overload Alerts</h2>
              <Link
                href="/admin/timetable/workload"
                className="text-xs font-semibold text-[#9c7216] hover:underline"
              >
                Full Report →
              </Link>
            </div>
            {!directory.canManage ? (
              <p className="text-xs text-slate-500">
                School-wide workload alerts are visible to Principal and Timetable Administrators.
              </p>
            ) : overloadedTeachers.length === 0 ? (
              <p className="text-sm text-emerald-700">
                All scheduled teachers are within daily and weekly workload thresholds.
              </p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {overloadedTeachers.slice(0, 5).map((item) => (
                  <li
                    key={item.staff_id}
                    className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-rose-900">
                        {teacherNameMap.get(item.staff_id) ?? item.staff_id}
                      </span>
                      <StatusBadge tone="rose">{item.weekly_periods} / wk</StatusBadge>
                    </div>
                    <p className="mt-1 text-rose-800">{item.overload_reasons.join(" · ")}</p>
                  </li>
                ))}
              </ul>
            )}
          </TimetableCard>
        </div>
      </div>

      {/* Create Bell Schedule Modal */}
      <ModalDialog
        open={bellModalOpen}
        title="Create Bell Schedule"
        subtitle="Define 1–15 non-overlapping periods in 24-hour HH:MM format."
        onClose={() => setBellModalOpen(false)}
      >
        <form onSubmit={handleSaveBellSchedule} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Schedule Name
              <input
                type="text"
                required
                maxLength={120}
                placeholder="e.g. Senior Wing — Summer Timings"
                value={bellName}
                onChange={(e) => setBellName(e.target.value)}
                className="tt-input"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Wing Scope
              <select
                value={bellWingId}
                onChange={(e) => setBellWingId(e.target.value)}
                className="tt-select"
              >
                <option value="">School-wide (All Wings)</option>
                {directory.wings.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={bellActive}
              onChange={(e) => setBellActive(e.target.checked)}
            />
            Set as active bell schedule immediately
          </label>

          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Periods ({bellPeriods.length}/15)
            </span>
            <button
              type="button"
              onClick={addBellPeriod}
              disabled={bellPeriods.length >= 15}
              className="tt-btn tt-btn-secondary py-1 text-xs"
            >
              + Add Period
            </button>
          </div>

          <div className="flex max-h-64 flex-col gap-2 overflow-y-auto pr-1">
            {bellPeriods.map((p, idx) => (
              <div
                key={idx}
                className="grid grid-cols-[54px_1fr_92px_88px_88px_32px] items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/70 p-2"
              >
                <input
                  type="number"
                  min={1}
                  max={15}
                  aria-label="Period number"
                  value={p.period_no}
                  onChange={(e) => updateBellPeriod(idx, { period_no: Number(e.target.value) })}
                  className="tt-input px-2 py-1 text-xs"
                />
                <input
                  type="text"
                  maxLength={80}
                  aria-label="Period label"
                  value={p.label}
                  onChange={(e) => updateBellPeriod(idx, { label: e.target.value })}
                  className="tt-input px-2 py-1 text-xs"
                />
                <select
                  aria-label="Period kind"
                  value={p.kind}
                  onChange={(e) => updateBellPeriod(idx, { kind: e.target.value as BellPeriodKind })}
                  className="tt-select px-1.5 py-1 text-xs"
                >
                  <option value="class">Class</option>
                  <option value="assembly">Assembly</option>
                  <option value="break">Break</option>
                  <option value="lunch">Lunch</option>
                </select>
                <input
                  type="time"
                  aria-label="Start time"
                  value={p.start_time}
                  onChange={(e) => updateBellPeriod(idx, { start_time: e.target.value })}
                  className="tt-input px-1.5 py-1 text-xs"
                />
                <input
                  type="time"
                  aria-label="End time"
                  value={p.end_time}
                  onChange={(e) => updateBellPeriod(idx, { end_time: e.target.value })}
                  className="tt-input px-1.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => removeBellPeriod(idx)}
                  aria-label="Remove period"
                  className="rounded-md p-1 text-xs font-bold text-rose-600 hover:bg-rose-100"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          {!bellValidation.valid ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <div className="font-bold">Please resolve timing conflicts:</div>
              <ul className="mt-1 list-disc pl-4">
                {bellValidation.errors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setBellModalOpen(false)}
              className="tt-btn tt-btn-secondary"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingBell || !bellValidation.valid || !bellName.trim()}
              className="tt-btn tt-btn-primary"
            >
              {savingBell ? "Saving…" : "Save Bell Schedule"}
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
