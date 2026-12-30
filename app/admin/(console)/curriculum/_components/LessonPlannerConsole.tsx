"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  BookMarked,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import {
  formatDisplayDate,
  getWeekDates,
  m6Fetch,
  shiftIsoDate,
  toIsoDate,
  validateLessonPlanInput,
  type DocumentRef,
  type HomeworkItem,
  type LessonPlanRow,
  type LessonPlanStatus,
  type TeacherTimetableResponse,
} from "../_lib/api";
import type { CurriculumDirectory } from "../_lib/directory";
import { CurriculumSubNav } from "./CurriculumSubNav";
import {
  CurAlert,
  CurCard,
  CurEmpty,
  CurField,
  CurHero,
  CurModal,
  CurPill,
  CurSkeleton,
  CurTable,
  CurTd,
  m6BtnDanger,
  m6BtnGhost,
  m6BtnGold,
  m6BtnPrimary,
  m6Input,
  type CurTone,
} from "./CurriculumUI";

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function statusTone(s: LessonPlanStatus): CurTone {
  if (s === "approved") return "ok";
  if (s === "submitted") return "gold";
  if (s === "returned") return "bad";
  return "neutral";
}

export function LessonPlannerConsole({
  directory,
}: {
  directory: CurriculumDirectory;
}) {
  const [anchorDate, setAnchorDate] = useState<string>(() => toIsoDate(new Date()));
  const [viewMode, setViewMode] = useState<"weekly" | "daily">("weekly");
  const [statusFilter, setStatusFilter] = useState<"" | LessonPlanStatus>("");
  const [plans, setPlans] = useState<LessonPlanRow[]>([]);
  const [timetable, setTimetable] = useState<TeacherTimetableResponse | null>(null);
  const [homework, setHomework] = useState<HomeworkItem[]>([]);
  const [documents, setDocuments] = useState<DocumentRef[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);

  // Lesson Plan Modal (Create or Edit)
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [editVersion, setEditVersion] = useState<number | null>(null);
  const [sectionId, setSectionId] = useState(directory.sections[0]?.id ?? "");
  const [subjectId, setSubjectId] = useState(directory.subjects[0]?.id ?? "");
  const [planDate, setPlanDate] = useState<string>(() => toIsoDate(new Date()));
  const [periodNo, setPeriodNo] = useState<string>("1");
  const [title, setTitle] = useState("");
  const [objectives, setObjectives] = useState("");
  const [activities, setActivities] = useState("");
  const [resources, setResources] = useState("");
  const [homeworkNote, setHomeworkNote] = useState("");

  const weekDates = useMemo(() => getWeekDates(anchorDate), [anchorDate]);
  const weekFrom = weekDates[0] ?? anchorDate;
  const weekTo = weekDates[6] ?? anchorDate;

  const loadWorkspace = useCallback(async (from: string, to: string, anchor: string, status: string) => {
    setLoading(true);
    const qs = new URLSearchParams({ from, to });
    if (status) qs.set("status", status);

    const [planRes, ttRes, hwRes, docRes] = await Promise.all([
      m6Fetch<{ items: LessonPlanRow[] }>(`/api/v1/teacher/lesson-plans?${qs.toString()}`),
      m6Fetch<TeacherTimetableResponse>(`/api/v1/teacher/timetable?on=${encodeURIComponent(anchor)}`),
      m6Fetch<{ items: HomeworkItem[] }>("/api/v1/homework"),
      m6Fetch<{ items: DocumentRef[] }>("/api/v1/documents?limit=20"),
    ]);

    setPlans(planRes.ok ? planRes.data.items ?? [] : []);
    setTimetable(ttRes.ok ? ttRes.data : null);
    setHomework(hwRes.ok ? hwRes.data.items ?? [] : []);
    setDocuments(docRes.ok ? docRes.data.items ?? [] : []);
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads weekly lesson plans and timetable on date/filter change
    void loadWorkspace(weekFrom, weekTo, anchorDate, statusFilter);
  }, [weekFrom, weekTo, anchorDate, statusFilter, loadWorkspace]);

  function openNewPlan(prefill?: { sectionId?: string; subjectName?: string; date?: string; period?: number }) {
    setEditId(null);
    setEditVersion(null);
    setSectionId(prefill?.sectionId ?? directory.sections[0]?.id ?? "");
    if (prefill?.subjectName) {
      const matched = directory.subjects.find(
        (s) => s.name.toLowerCase() === prefill.subjectName?.toLowerCase(),
      );
      if (matched) setSubjectId(matched.id);
    } else if (!subjectId && directory.subjects[0]) {
      setSubjectId(directory.subjects[0].id);
    }
    setPlanDate(prefill?.date ?? anchorDate);
    setPeriodNo(prefill?.period ? String(prefill.period) : "1");
    setTitle("");
    setObjectives("");
    setActivities("");
    setResources("");
    setHomeworkNote("");
    setShowPlanModal(true);
  }

  function openEditPlan(p: LessonPlanRow) {
    setEditId(p.id);
    setEditVersion(p.version);
    setSectionId(p.section_id);
    setSubjectId(p.subject_id);
    setPlanDate(p.plan_date);
    setPeriodNo(p.period_no != null ? String(p.period_no) : "");
    setTitle(p.title);
    setObjectives(p.objectives);
    setActivities(p.activities ?? "");
    setResources(p.resources ?? "");
    setHomeworkNote(p.homework_note ?? "");
    setShowPlanModal(true);
  }

  async function savePlan(e: FormEvent) {
    e.preventDefault();
    const pNo = periodNo.trim() ? Number(periodNo) : null;
    const err = validateLessonPlanInput({
      section_id: sectionId,
      subject_id: subjectId,
      plan_date: planDate,
      period_no: pNo,
      title,
      objectives,
    });
    if (err) {
      setAlert({ tone: "bad", text: err });
      return;
    }
    setBusy(true);
    const res = await m6Fetch<LessonPlanRow>("/api/v1/teacher/lesson-plans", {
      method: "POST",
      body: JSON.stringify({
        ...(editId ? { id: editId, expected_version: editVersion } : {}),
        section_id: sectionId,
        subject_id: subjectId,
        plan_date: planDate,
        period_no: pNo,
        title: title.trim(),
        objectives: objectives.trim(),
        activities: activities.trim() || null,
        resources: resources.trim() || null,
        homework_note: homeworkNote.trim() || null,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowPlanModal(false);
    setAlert({ tone: "ok", text: editId ? "Lesson plan updated (draft saved)." : "Lesson plan draft created." });
    await loadWorkspace(weekFrom, weekTo, anchorDate, statusFilter);
  }

  async function submitPlan(id: string) {
    setBusy(true);
    const res = await m6Fetch(`/api/v1/teacher/lesson-plans/${id}/submit`, { method: "POST" });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({ tone: "ok", text: "Lesson plan submitted to Academic Coordinator for review." });
    await loadWorkspace(weekFrom, weekTo, anchorDate, statusFilter);
  }

  async function deletePlan(id: string) {
    if (!window.confirm("Delete this draft lesson plan?")) return;
    setBusy(true);
    const res = await m6Fetch(`/api/v1/teacher/lesson-plans/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({ tone: "ok", text: "Draft lesson plan deleted." });
    await loadWorkspace(weekFrom, weekTo, anchorDate, statusFilter);
  }

  const plansByDate = useMemo(() => {
    const map = new Map<string, LessonPlanRow[]>();
    for (const p of plans) {
      map.set(p.plan_date, [...(map.get(p.plan_date) ?? []), p]);
    }
    return map;
  }, [plans]);

  const dailyPlans = plansByDate.get(anchorDate) ?? [];

  return (
    <div className="space-y-6">
      <CurHero
        eyebrow="Module 6 · Teacher Daily & Weekly Lesson Planner (M20 + M7)"
        title="Teacher Lesson-Plan Calendar & Classroom Resources"
        subtitle="Author daily and weekly lesson plans with learning objectives, methodologies, classroom activities, M25 resources, and homework notes directly from your timetable."
        actions={
          <button type="button" onClick={() => openNewPlan()} className={m6BtnGold}>
            <Plus className="h-4 w-4" />
            New Lesson Plan
          </button>
        }
      />

      <CurriculumSubNav />

      {alert ? <CurAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Calendar Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white/80 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setAnchorDate((d) => shiftIsoDate(d, viewMode === "weekly" ? -7 : -1))} className={m6BtnGhost} aria-label="Previous">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[190px] text-center text-sm font-semibold text-[#0B1B3B]">
            {viewMode === "weekly"
              ? `${formatDisplayDate(weekFrom)} – ${formatDisplayDate(weekTo)}`
              : formatDisplayDate(anchorDate)}
          </span>
          <button type="button" onClick={() => setAnchorDate((d) => shiftIsoDate(d, viewMode === "weekly" ? 7 : 1))} className={m6BtnGhost} aria-label="Next">
            <ChevronRight className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setAnchorDate(toIsoDate(new Date()))} className={m6BtnGhost}>
            Today
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by status"
            className={`${m6Input} w-auto py-1.5 text-xs`}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "" | LessonPlanStatus)}
          >
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="submitted">Submitted</option>
            <option value="approved">Approved</option>
            <option value="returned">Returned</option>
          </select>
          <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setViewMode("weekly")}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${viewMode === "weekly" ? "bg-[#0B1B3B] text-white" : "text-slate-600"}`}
            >
              Weekly
            </button>
            <button
              type="button"
              onClick={() => setViewMode("daily")}
              className={`rounded-lg px-3 py-1 text-xs font-semibold ${viewMode === "daily" ? "bg-[#0B1B3B] text-white" : "text-slate-600"}`}
            >
              Daily
            </button>
          </div>
        </div>
      </div>

      {/* Weekly Grid or Daily Agenda */}
      {loading ? (
        <CurCard><CurSkeleton rows={5} /></CurCard>
      ) : viewMode === "weekly" ? (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-7">
          {weekDates.map((iso, idx) => {
            const dayPlans = plansByDate.get(iso) ?? [];
            const daySlots = (timetable?.slots ?? []).filter((s) => s.day_of_week === idx + 1);
            return (
              <div key={iso} className="m6-cal-day flex min-h-[240px] flex-col rounded-2xl p-3">
                <div className="mb-2.5 flex items-center justify-between border-b border-slate-100 pb-2">
                  <div>
                    <p className="text-xs font-bold text-[#0B1B3B]">{DAY_NAMES[idx]}</p>
                    <p className="text-[11px] text-slate-500">{iso.slice(5)}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNewPlan({ date: iso })}
                    className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-[#0B1B3B]"
                    title={`Add plan for ${iso}`}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex-1 space-y-2">
                  {dayPlans.map((p) => (
                    <div key={p.id} className="rounded-xl border border-slate-200/90 bg-slate-50/90 p-2.5 text-xs">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[10px] font-semibold text-slate-500">
                          {p.period_no ? `P${p.period_no}` : "Flex"}
                        </span>
                        <CurPill tone={statusTone(p.status)}>{p.status}</CurPill>
                      </div>
                      <p className="mt-1 font-semibold text-[#0B1B3B]">{p.title}</p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {p.section ?? directory.sectionLabels[p.section_id] ?? "Section"} · {p.subject ?? directory.subjectLabels[p.subject_id] ?? "Subject"}
                      </p>
                      {p.review_note ? (
                        <p className="mt-1 rounded-md bg-rose-50 px-2 py-1 text-[10px] text-rose-800">
                          Note: {p.review_note}
                        </p>
                      ) : null}
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {p.status === "draft" || p.status === "returned" ? (
                          <>
                            <button type="button" onClick={() => openEditPlan(p)} className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 ring-1 ring-slate-200 hover:text-[#0B1B3B]">
                              <Pencil className="h-3 w-3" /> Edit
                            </button>
                            <button type="button" disabled={busy} onClick={() => void submitPlan(p.id)} className="inline-flex items-center gap-1 rounded-md bg-[#0B1B3B] px-2 py-0.5 text-[11px] font-medium text-white hover:bg-[#152B56]">
                              <Send className="h-3 w-3" /> Submit
                            </button>
                          </>
                        ) : null}
                        {p.status === "draft" ? (
                          <button type="button" disabled={busy} onClick={() => void deletePlan(p.id)} className="rounded-md p-1 text-rose-600 hover:bg-rose-50" aria-label="Delete draft">
                            <Trash2 className="h-3 w-3" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}

                  {daySlots.length > 0 ? (
                    <div className="pt-1">
                      <p className="mb-1 text-[10px] font-semibold text-slate-400 uppercase">Timetable slots</p>
                      {daySlots.map((sl) => (
                        <button
                          key={sl.slot_id}
                          type="button"
                          onClick={() => openNewPlan({ sectionId: sl.section_id, subjectName: sl.subject, date: iso, period: sl.period_no })}
                          className="mb-1 block w-full rounded-lg border border-dashed border-slate-200 bg-white/70 px-2 py-1 text-left text-[10px] text-slate-600 hover:border-[#C89B3C] hover:text-[#0B1B3B]"
                        >
                          <Clock className="mr-1 inline h-2.5 w-2.5 text-[#C89B3C]" />
                          P{sl.period_no} · {sl.section} · {sl.subject}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <CurCard
          title={`Daily Lesson Agenda · ${formatDisplayDate(anchorDate)}`}
          subtitle="Detailed learning objectives, activities, teaching resources, and homework notes"
        >
          {dailyPlans.length === 0 ? (
            <CurEmpty
              icon={<CalendarDays className="h-5 w-5" />}
              title="No lesson plans for this day"
              description="Click New Lesson Plan to author a plan for this date."
            />
          ) : (
            <div className="space-y-4">
              {dailyPlans.map((p) => (
                <div key={p.id} className="rounded-2xl border border-slate-200/80 bg-white/90 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <CurPill tone="navy">{p.period_no ? `Period ${p.period_no}` : "Flexible"}</CurPill>
                        <CurPill tone={statusTone(p.status)}>{p.status}</CurPill>
                      </div>
                      <h3 className="mt-2 font-display text-lg font-semibold text-[#0B1B3B]">{p.title}</h3>
                      <p className="text-xs text-slate-500">
                        {p.section ?? directory.sectionLabels[p.section_id]} · {p.subject ?? directory.subjectLabels[p.subject_id]}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      {p.status === "draft" || p.status === "returned" ? (
                        <>
                          <button type="button" onClick={() => openEditPlan(p)} className={m6BtnGhost}>Edit</button>
                          <button type="button" disabled={busy} onClick={() => void submitPlan(p.id)} className={m6BtnPrimary}>Submit for Approval</button>
                        </>
                      ) : null}
                      {p.status === "draft" ? (
                        <button type="button" disabled={busy} onClick={() => void deletePlan(p.id)} className={m6BtnDanger}>Delete</button>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="font-semibold text-[#0B1B3B]">Objectives & Methodology</p>
                      <p className="mt-1 whitespace-pre-wrap text-slate-700">{p.objectives}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="font-semibold text-[#0B1B3B]">Classroom Activities</p>
                      <p className="mt-1 whitespace-pre-wrap text-slate-700">{p.activities ?? "—"}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="font-semibold text-[#0B1B3B]">Teaching Resources & Documents</p>
                      <p className="mt-1 whitespace-pre-wrap text-slate-700">{p.resources ?? "—"}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="font-semibold text-[#0B1B3B]">Homework / Assignment Note</p>
                      <p className="mt-1 whitespace-pre-wrap text-slate-700">{p.homework_note ?? "—"}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CurCard>
      )}

      {/* Homework & M25 Supporting Documents */}
      <div className="grid gap-6 lg:grid-cols-2">
        <CurCard
          title={`Homework & Assignment Feed (${homework.length})`}
          subtitle="Live read-only view from /api/v1/homework to keep lesson plans and assignments aligned"
        >
          {homework.length === 0 ? (
            <CurEmpty icon={<BookMarked className="h-5 w-5" />} title="No homework assignments" description="Published assignments appear here alongside your weekly lesson plans." />
          ) : (
            <CurTable head={["Assignment", "Due Date", "Status"]}>
              {homework.slice(0, 8).map((h) => (
                <tr key={h.id}>
                  <CurTd className="font-medium text-[#0B1B3B]">{h.title}</CurTd>
                  <CurTd>{formatDisplayDate(h.due_date)}</CurTd>
                  <CurTd><CurPill tone="ok">{h.status ?? "active"}</CurPill></CurTd>
                </tr>
              ))}
            </CurTable>
          )}
        </CurCard>

        <CurCard
          title={`Supporting Document References (M25 · ${documents.length})`}
          subtitle="Reference official school handouts or curriculum guides from /api/v1/documents in your lesson resources"
        >
          {documents.length === 0 ? (
            <CurEmpty icon={<FileText className="h-5 w-5" />} title="No M25 documents available" description="School documents uploaded in Module 25 can be referenced in lesson plans." />
          ) : (
            <CurTable head={["Document", "Category", "Added"]}>
              {documents.slice(0, 8).map((d) => (
                <tr key={d.id}>
                  <CurTd className="font-medium text-[#0B1B3B]">{d.title ?? d.file_name ?? d.id.slice(0, 8)}</CurTd>
                  <CurTd className="text-xs">{d.document_type ?? d.category ?? "General"}</CurTd>
                  <CurTd className="text-xs">{formatDisplayDate(d.created_at)}</CurTd>
                </tr>
              ))}
            </CurTable>
          )}
        </CurCard>
      </div>

      {/* Create / Edit Lesson Plan Modal */}
      {showPlanModal ? (
        <CurModal
          title={editId ? "Edit Lesson Plan" : "Create Daily / Weekly Lesson Plan"}
          subtitle="Saved via M20 /api/v1/teacher/lesson-plans with optimistic version locking and teacher class/subject authorization."
          onClose={() => setShowPlanModal(false)}
        >
          <form onSubmit={savePlan} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <CurField label="Class & Section *">
                <select className={m6Input} value={sectionId} onChange={(e) => setSectionId(e.target.value)} required>
                  {directory.sections.map((s) => (
                    <option key={s.id} value={s.id}>{directory.sectionLabels[s.id] ?? s.name}</option>
                  ))}
                </select>
              </CurField>
              <CurField label="Subject *">
                <select className={m6Input} value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
                  {directory.subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>{sub.name} ({sub.code})</option>
                  ))}
                </select>
              </CurField>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <CurField label="Lesson Date *">
                <input type="date" className={m6Input} value={planDate} onChange={(e) => setPlanDate(e.target.value)} required />
              </CurField>
              <CurField label="Period No (1–12)">
                <input type="number" min={1} max={12} className={m6Input} value={periodNo} onChange={(e) => setPeriodNo(e.target.value)} />
              </CurField>
              <CurField label="Plan Title *">
                <input className={m6Input} value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={200} placeholder="e.g. Quadratic Equations Intro" required />
              </CurField>
            </div>
            <CurField label="Learning Objectives & Teaching Methodology *" hint="3–4000 characters; cite M5 competency codes where applicable">
              <textarea className={`${m6Input} min-h-[84px]`} value={objectives} onChange={(e) => setObjectives(e.target.value)} minLength={3} maxLength={4000} required />
            </CurField>
            <CurField label="Classroom Activities (optional)">
              <textarea className={`${m6Input} min-h-[72px]`} value={activities} onChange={(e) => setActivities(e.target.value)} maxLength={8000} />
            </CurField>
            <div className="grid gap-3 sm:grid-cols-2">
              <CurField label="Teaching Resources & M25 Refs (optional)">
                <textarea className={`${m6Input} min-h-[68px]`} value={resources} onChange={(e) => setResources(e.target.value)} maxLength={4000} />
              </CurField>
              <CurField label="Homework / Practice Note (optional)">
                <textarea className={`${m6Input} min-h-[68px]`} value={homeworkNote} onChange={(e) => setHomeworkNote(e.target.value)} maxLength={2000} />
              </CurField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowPlanModal(false)} className={m6BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m6BtnPrimary}>{busy ? "Saving…" : "Save Draft"}</button>
            </div>
          </form>
        </CurModal>
      ) : null}
    </div>
  );
}
