"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { BookMarked, Clock, Plus, Trash2, UserCheck, Users } from "lucide-react";
import {
  labelFor,
  m5Fetch,
  validateTeacherAssignmentInput,
  type ClassSubjectRow,
  type StaffMember,
  type TeacherAssignmentRow,
  type TimetableSlotRow,
  type TimetableWorkloadRow,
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
  m5BtnDanger,
  m5BtnGhost,
  m5BtnPrimary,
  m5Input,
} from "./AcademicsUI";

const DAYS = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function AllocationsConsole({
  directory,
  role,
}: {
  directory: AcademicDirectory;
  role: string;
}) {
  const canManage = role === "principal" || role === "admin_staff" || role === "trustee";
  const [sessionId, setSessionId] = useState(directory.activeSessionId ?? "");
  const [filterClassId, setFilterClassId] = useState("");
  const [filterSectionId, setFilterSectionId] = useState("");
  const [classSubjects, setClassSubjects] = useState<ClassSubjectRow[]>([]);
  const [assignments, setAssignments] = useState<TeacherAssignmentRow[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [workload, setWorkload] = useState<TimetableWorkloadRow[]>([]);
  const [slots, setSlots] = useState<TimetableSlotRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);

  // Modals
  const [showCsModal, setShowCsModal] = useState(false);
  const [showTaModal, setShowTaModal] = useState(false);

  // Class-Subject form
  const [csClassId, setCsClassId] = useState(directory.classes[0]?.id ?? "");
  const [csSubjectId, setCsSubjectId] = useState(directory.subjects[0]?.id ?? "");
  const [csMandatory, setCsMandatory] = useState(true);

  // Teacher assignment form
  const [taStaffId, setTaStaffId] = useState("");
  const [taSectionId, setTaSectionId] = useState(directory.sections[0]?.id ?? "");
  const [taIsClassTeacher, setTaIsClassTeacher] = useState(false);
  const [taSubjectId, setTaSubjectId] = useState(directory.subjects[0]?.id ?? "");

  const loadData = useCallback(async (sid: string, secId: string) => {
    setLoading(true);
    const qs = sid ? `?academic_session_id=${encodeURIComponent(sid)}&limit=200` : "?limit=200";
    const [csRes, taRes, staffRes, wlRes, slotRes] = await Promise.all([
      m5Fetch<{ items: ClassSubjectRow[] }>(`/api/v1/academics/class-subjects${qs}`),
      m5Fetch<{ items: TeacherAssignmentRow[] }>(`/api/v1/academics/teacher-assignments${qs}`),
      m5Fetch<{ items: StaffMember[] }>("/api/v1/staff?limit=200"),
      sid ? m5Fetch<{ items?: TimetableWorkloadRow[] } | TimetableWorkloadRow[]>(`/api/v1/timetable/workload?academic_session_id=${encodeURIComponent(sid)}`) : Promise.resolve({ ok: false as const, error: "", status: 0 }),
      sid ? m5Fetch<{ items: TimetableSlotRow[] }>(`/api/v1/timetable/slots?academic_session_id=${encodeURIComponent(sid)}${secId ? `&section_id=${encodeURIComponent(secId)}` : ""}`) : Promise.resolve({ ok: false as const, error: "", status: 0 }),
    ]);

    setClassSubjects(csRes.ok ? csRes.data.items ?? [] : []);
    setAssignments(taRes.ok ? taRes.data.items ?? [] : []);
    const staffList = staffRes.ok ? staffRes.data.items ?? [] : [];
    setStaff(staffList);
    if (staffList[0] && !taStaffId) setTaStaffId(staffList[0].id);

    if (wlRes.ok) {
      const list = Array.isArray(wlRes.data) ? wlRes.data : wlRes.data.items ?? [];
      setWorkload(list);
    } else {
      setWorkload([]);
    }
    setSlots(slotRes.ok ? slotRes.data.items ?? [] : []);
    setLoading(false);
  }, [taStaffId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads session allocations on filter change
    void loadData(sessionId, filterSectionId);
  }, [sessionId, filterSectionId, loadData]);

  const staffLabels = useMemo(
    () => Object.fromEntries(staff.map((s) => [s.id, s.designation ? `${s.full_name} (${s.designation})` : s.full_name])),
    [staff],
  );

  const filteredClassSubjects = useMemo(
    () => (filterClassId ? classSubjects.filter((r) => r.class_id === filterClassId) : classSubjects),
    [classSubjects, filterClassId],
  );

  const filteredAssignments = useMemo(
    () => (filterSectionId ? assignments.filter((a) => a.section_id === filterSectionId) : assignments),
    [assignments, filterSectionId],
  );

  async function handleCreateClassSubject(e: FormEvent) {
    e.preventDefault();
    if (!sessionId) return setAlert({ tone: "bad", text: "Select an academic session first." });
    setBusy(true);
    const res = await m5Fetch("/api/v1/academics/class-subjects", {
      method: "POST",
      body: JSON.stringify({
        academic_session_id: sessionId,
        class_id: csClassId,
        subject_id: csSubjectId,
        is_mandatory: csMandatory,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowCsModal(false);
    setAlert({ tone: "ok", text: "Subject allocated to class." });
    await loadData(sessionId, filterSectionId);
  }

  async function toggleMandatory(row: ClassSubjectRow) {
    setBusy(true);
    const res = await m5Fetch(`/api/v1/academics/class-subjects/${row.id}`, {
      method: "PATCH",
      body: JSON.stringify({ is_mandatory: !row.is_mandatory }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    await loadData(sessionId, filterSectionId);
  }

  async function handleCreateAssignment(e: FormEvent) {
    e.preventDefault();
    const payload = {
      academic_session_id: sessionId,
      staff_id: taStaffId,
      section_id: taSectionId,
      subject_id: taIsClassTeacher ? null : taSubjectId || null,
      is_class_teacher: taIsClassTeacher,
    };
    const err = validateTeacherAssignmentInput(payload);
    if (err) return setAlert({ tone: "bad", text: err });
    setBusy(true);
    const res = await m5Fetch("/api/v1/academics/teacher-assignments", {
      method: "POST",
      body: JSON.stringify(payload),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowTaModal(false);
    setAlert({ tone: "ok", text: "Teacher assignment saved." });
    await loadData(sessionId, filterSectionId);
  }

  async function removeRow(segment: "class-subjects" | "teacher-assignments", id: string) {
    if (!window.confirm("Remove this allocation?")) return;
    setBusy(true);
    const res = await m5Fetch(`/api/v1/academics/${segment}/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({ tone: "ok", text: "Allocation removed." });
    await loadData(sessionId, filterSectionId);
  }

  return (
    <div className="space-y-6">
      <AcadHero
        eyebrow="Module 5 · Allocations & M7 Integration"
        title="Subject Allocation, Teacher Assignment & Weekly Load"
        subtitle="Map mandatory or elective subjects to classes, assign class teachers and subject teachers per section, and inspect live weekly timetable load from M7."
        actions={
          <select
            aria-label="Academic session"
            className="rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-sm font-medium text-white backdrop-blur-md focus:border-[#E8C97A] focus:outline-none"
            value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}
          >
            {directory.sessions.map((s) => (
              <option key={s.id} value={s.id} className="text-slate-900">{s.name}</option>
            ))}
          </select>
        }
      />

      <AcademicsSubNav />

      {alert ? <AcadAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Class-Subject Allocation */}
      <AcadCard
        title="Class-Wise Subject Allocation"
        subtitle="Control which subjects are mandatory or elective for each grade in the selected session"
        actions={
          <>
            <select
              aria-label="Filter by class"
              className={`${m5Input} w-auto min-w-[160px] py-1.5 text-xs`}
              value={filterClassId}
              onChange={(e) => setFilterClassId(e.target.value)}
            >
              <option value="">All classes</option>
              {directory.classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {canManage ? (
              <button type="button" onClick={() => setShowCsModal(true)} className={m5BtnPrimary}>
                <Plus className="h-4 w-4" />
                Allocate Subject
              </button>
            ) : null}
          </>
        }
      >
        {loading ? (
          <AcadSkeleton rows={4} />
        ) : filteredClassSubjects.length === 0 ? (
          <AcadEmpty
            icon={<BookMarked className="h-5 w-5" />}
            title="No subject allocations for this filter"
            description="Bind subjects to classes to drive syllabus, timetable, and examination setup."
          />
        ) : (
          <AcadTable head={["Class", "Subject", "Requirement", "Actions"]}>
            {filteredClassSubjects.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50/70">
                <AcadTd className="font-semibold text-[#0B1B3B]">{labelFor(directory.classLabels, r.class_id)}</AcadTd>
                <AcadTd>{labelFor(directory.subjectLabels, r.subject_id)}</AcadTd>
                <AcadTd>
                  <AcadPill tone={r.is_mandatory ? "navy" : "gold"}>
                    {r.is_mandatory ? "Mandatory" : "Elective / Optional"}
                  </AcadPill>
                </AcadTd>
                <AcadTd>
                  {canManage ? (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} onClick={() => void toggleMandatory(r)} className={m5BtnGhost}>
                        Switch to {r.is_mandatory ? "Elective" : "Mandatory"}
                      </button>
                      <button type="button" disabled={busy} onClick={() => void removeRow("class-subjects", r.id)} className={m5BtnDanger}>
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove
                      </button>
                    </div>
                  ) : (
                    "—"
                  )}
                </AcadTd>
              </tr>
            ))}
          </AcadTable>
        )}
      </AcadCard>

      {/* Teacher Assignments */}
      <AcadCard
        title="Teacher Assignments (Class Teacher & Subject Teachers)"
        subtitle="Class-teacher bindings carry no subject; subject-teacher bindings map one teacher to a section and subject"
        actions={
          <>
            <select
              aria-label="Filter by section"
              className={`${m5Input} w-auto min-w-[170px] py-1.5 text-xs`}
              value={filterSectionId}
              onChange={(e) => setFilterSectionId(e.target.value)}
            >
              <option value="">All sections</option>
              {directory.sections.map((s) => (
                <option key={s.id} value={s.id}>{labelFor(directory.sectionLabels, s.id)}</option>
              ))}
            </select>
            {canManage ? (
              <button type="button" onClick={() => setShowTaModal(true)} className={m5BtnPrimary}>
                <UserCheck className="h-4 w-4" />
                Assign Teacher
              </button>
            ) : null}
          </>
        }
      >
        {loading ? (
          <AcadSkeleton rows={4} />
        ) : filteredAssignments.length === 0 ? (
          <AcadEmpty
            icon={<Users className="h-5 w-5" />}
            title="No teacher assignments yet"
            description="Assign class teachers and subject teachers so teachers can access attendance, homework, and academic intelligence."
          />
        ) : (
          <AcadTable head={["Section", "Teacher", "Role", "Subject", "Actions"]}>
            {filteredAssignments.map((a) => (
              <tr key={a.id} className="hover:bg-slate-50/70">
                <AcadTd className="font-semibold text-[#0B1B3B]">{labelFor(directory.sectionLabels, a.section_id)}</AcadTd>
                <AcadTd>{labelFor(staffLabels, a.staff_id)}</AcadTd>
                <AcadTd>
                  <AcadPill tone={a.is_class_teacher ? "gold" : "navy"}>
                    {a.is_class_teacher ? "Class Teacher" : "Subject Teacher"}
                  </AcadPill>
                </AcadTd>
                <AcadTd>{a.is_class_teacher ? "All (Homeroom)" : labelFor(directory.subjectLabels, a.subject_id)}</AcadTd>
                <AcadTd>
                  {canManage ? (
                    <button type="button" disabled={busy} onClick={() => void removeRow("teacher-assignments", a.id)} className={m5BtnDanger}>
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  ) : (
                    "—"
                  )}
                </AcadTd>
              </tr>
            ))}
          </AcadTable>
        )}
      </AcadCard>

      {/* M7 Timetable Workload & Schedule Integration (Read-only) */}
      <div className="grid gap-6 lg:grid-cols-2">
        <AcadCard
          title="Weekly Teacher Workload (M7 Timetable)"
          subtitle="Read-only teaching load sourced directly from /api/v1/timetable/workload"
        >
          {workload.length === 0 ? (
            <AcadEmpty
              icon={<Clock className="h-5 w-5" />}
              title="No timetable load data"
              description="Once timetable slots are published in Module 7, weekly teaching periods per faculty member appear here."
            />
          ) : (
            <AcadTable head={["Faculty Member", "Periods / Week"]}>
              {workload.map((w) => (
                <tr key={w.staff_id}>
                  <AcadTd className="font-medium text-[#0B1B3B]">
                    {w.staff_name ?? labelFor(staffLabels, w.staff_id)}
                  </AcadTd>
                  <AcadTd className="font-mono font-semibold">
                    {w.periods_per_week ?? w.total_slots ?? 0}
                  </AcadTd>
                </tr>
              ))}
            </AcadTable>
          )}
        </AcadCard>

        <AcadCard
          title="Active Academic Schedule Slots (M7 Timetable)"
          subtitle="Read-only preview from /api/v1/timetable/slots"
        >
          {slots.length === 0 ? (
            <AcadEmpty
              icon={<Clock className="h-5 w-5" />}
              title="No timetable slots found"
              description="Filter by section or publish timetable periods in Module 7 to inspect daily class schedules."
            />
          ) : (
            <AcadTable head={["Day", "Section", "Subject", "Teacher"]}>
              {slots.slice(0, 12).map((sl) => (
                <tr key={sl.id}>
                  <AcadTd className="font-semibold text-[#0B1B3B]">{DAYS[sl.day_of_week] ?? `Day ${sl.day_of_week}`}</AcadTd>
                  <AcadTd>{labelFor(directory.sectionLabels, sl.section_id)}</AcadTd>
                  <AcadTd>{sl.subject_name ?? labelFor(directory.subjectLabels, sl.subject_id)}</AcadTd>
                  <AcadTd>{sl.staff_name ?? labelFor(staffLabels, sl.staff_id)}</AcadTd>
                </tr>
              ))}
            </AcadTable>
          )}
        </AcadCard>
      </div>

      {/* Allocate Subject Modal */}
      {showCsModal ? (
        <AcadModal title="Allocate Subject to Class" onClose={() => setShowCsModal(false)}>
          <form onSubmit={handleCreateClassSubject} className="space-y-4">
            <AcadField label="Class *">
              <select className={m5Input} value={csClassId} onChange={(e) => setCsClassId(e.target.value)} required>
                {directory.classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </AcadField>
            <AcadField label="Subject *">
              <select className={m5Input} value={csSubjectId} onChange={(e) => setCsSubjectId(e.target.value)} required>
                {directory.subjects.map((s) => (
                  <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
                ))}
              </select>
            </AcadField>
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
              <input type="checkbox" checked={csMandatory} onChange={(e) => setCsMandatory(e.target.checked)} className="h-4 w-4 rounded border-slate-300" />
              Mandatory subject for all students in this class
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowCsModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Allocation</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {/* Assign Teacher Modal */}
      {showTaModal ? (
        <AcadModal title="Assign Teacher to Section" onClose={() => setShowTaModal(false)}>
          <form onSubmit={handleCreateAssignment} className="space-y-4">
            <AcadField label="Teacher / Staff Member *">
              <select className={m5Input} value={taStaffId} onChange={(e) => setTaStaffId(e.target.value)} required>
                <option value="">Select staff…</option>
                {staff.map((st) => (
                  <option key={st.id} value={st.id}>{st.full_name}{st.designation ? ` · ${st.designation}` : ""}</option>
                ))}
              </select>
            </AcadField>
            <AcadField label="Section *">
              <select className={m5Input} value={taSectionId} onChange={(e) => setTaSectionId(e.target.value)} required>
                {directory.sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>{labelFor(directory.sectionLabels, sec.id)}</option>
                ))}
              </select>
            </AcadField>
            <label className="flex items-center gap-2.5 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={taIsClassTeacher}
                onChange={(e) => setTaIsClassTeacher(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Assign as Homeroom Class Teacher (no single subject)
            </label>
            {!taIsClassTeacher ? (
              <AcadField label="Subject *">
                <select className={m5Input} value={taSubjectId} onChange={(e) => setTaSubjectId(e.target.value)} required>
                  {directory.subjects.map((sub) => (
                    <option key={sub.id} value={sub.id}>{sub.name} ({sub.code})</option>
                  ))}
                </select>
              </AcadField>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTaModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Assignment</button>
            </div>
          </form>
        </AcadModal>
      ) : null}
    </div>
  );
}
