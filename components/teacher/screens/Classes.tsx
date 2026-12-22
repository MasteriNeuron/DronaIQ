"use client";

import { useMemo, useState } from "react";
import { api } from "../api";
import type { Classes, TeacherClass } from "../types";
import { ATTENDANCE_CHOICES, rollCallSummary, startingRollCall, todayIst } from "@/lib/modules/teacher/ui-logic";
import { pctLabel } from "@/lib/modules/family/ui-logic";
import { Banner, Btn, EmptyNote, Modal, Panel, ScreenHeader, SearchBox, SelectField, Status, useAction, useNotice, useResource } from "@/components/inventory-procurement/kit";
import { PortalErrorState } from "@/components/portal/PortalErrorState";

export const Load = ({ error, retry }: { error: string; retry: () => void }) => <PortalErrorState compact message={error} onRetry={retry} />;
export const Skeleton = () => <div className="h-40 animate-pulse rounded-xl bg-slate-100" aria-busy="true" aria-label="Loading" />;

/** The teacher's own classes, loaded once per screen. The server decides what is theirs. */
export function useClasses() {
  const r = useResource((s) => api.classes({ signal: s }), []);
  return { ...r, classes: (r.data as Classes | null)?.items ?? [], sessionId: (r.data as Classes | null)?.session_id ?? null };
}
export type ClassesState = ReturnType<typeof useClasses>;

/** A class picker that remembers nothing: it only offers sections from the server's list. */
export function ClassPicker({ state, value, onChange }: { state: ClassesState; value: string; onChange: (v: string) => void }) {
  if (state.classes.length < 2) return null;
  return <div className="w-full sm:w-64"><SelectField label="Class" value={value} onChange={onChange} options={state.classes.map((c) => ({ value: c.section_id, label: c.label }))} /></div>;
}
export const pickClass = (classes: readonly TeacherClass[], id: string): TeacherClass | null => classes.find((c) => c.section_id === id) ?? classes[0] ?? null;

export function NoClasses() {
  return <EmptyNote>You are not assigned to any class this session yet. Ask the school office to assign your classes.</EmptyNote>;
}

export function ClassesScreen({ state }: { state: ClassesState }) {
  const [sel, setSel] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const cls = pickClass(state.classes, sel);
  const roster = useResource((s) => (cls ? api.roster(cls.section_id, { signal: s }) : Promise.resolve(null)), [cls?.section_id]);
  const rows = useMemo(() => (roster.data?.items ?? []).filter((x) => `${x.full_name} ${x.admission_no}`.toLowerCase().includes(q.trim().toLowerCase())), [roster.data, q]);
  if (state.error && !state.data) return <Load error={state.error} retry={state.reload} />;
  if (!state.data) return <Skeleton />;
  if (!cls) return <NoClasses />;
  return (
    <>
      <ScreenHeader title="My classes" description="The classes and subjects assigned to you this session." />
      <div className="flex flex-wrap items-end gap-3"><ClassPicker state={state} value={cls.section_id} onChange={setSel} /><div className="min-w-48 flex-1"><SearchBox value={q} onChange={setQ} placeholder="Search students" /></div></div>
      <Panel title={cls.label} description={`${cls.is_class_teacher ? "You are the class teacher. " : ""}${cls.subjects.map((s) => s.name).join(", ") || "All subjects"} · ${cls.student_count} students`}>
        {roster.error && !roster.data ? <Load error={roster.error} retry={roster.reload} /> : !roster.data ? <Skeleton /> : rows.length === 0 ? <EmptyNote>{q ? "No student matches your search." : "No students are enrolled in this class."}</EmptyNote> : (
          <div className="overflow-x-auto"><table className="min-w-full text-sm"><caption className="sr-only">Students of {cls.label}</caption>
            <thead className="text-left text-xs uppercase text-[#64748B]"><tr><th scope="col" className="py-2 pr-3">Roll</th><th scope="col" className="py-2 pr-3">Name</th><th scope="col" className="py-2 pr-3">Admission no.</th><th scope="col" className="py-2">Today</th></tr></thead>
            <tbody className="divide-y divide-[#E2E8F0]">{rows.map((s) => (
              <tr key={s.student_id}><td className="py-2 pr-3">{s.roll_no ?? "–"}</td>
                <td className="py-2 pr-3"><button className="font-medium text-[#167C80] underline" onClick={() => setOpen(s.student_id)}>{s.full_name}</button></td>
                <td className="py-2 pr-3">{s.admission_no}</td>
                <td className="py-2">{s.attendance_today ? <Status value={s.attendance_today} /> : s.on_approved_leave ? <Status value="approved" label="On leave" /> : <span className="text-xs text-[#94A3B8]">Not marked</span>}</td></tr>
            ))}</tbody></table></div>
        )}
      </Panel>
      {open ? <StudentModal id={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function StudentModal({ id, onClose }: { id: string; onClose: () => void }) {
  const r = useResource((s) => api.student(id, { signal: s }), [id]);
  const d = r.data;
  return (
    <Modal title={d?.student.full_name ?? "Student"} onClose={onClose} footer={<Btn variant="secondary" onClick={onClose}>Close</Btn>}>
      {r.error && !d ? <Load error={r.error} retry={r.reload} /> : !d ? <Skeleton /> : (
        <div className="space-y-4 text-sm">
          <dl className="grid gap-3 sm:grid-cols-2">
            {([["Admission number", d.student.admission_no], ["Class", `${d.student.class_label}${d.student.section ? ` ${d.student.section}` : ""}`], ["Roll number", String(d.student.roll_no ?? "–")], ...(d.is_class_teacher ? [["Guardian", `${d.student.guardian_name ?? "–"} ${d.student.guardian_phone ?? ""}`.trim()]] : [])] as Array<[string, string]>).map(([k, v]) => <div key={k}><dt className="text-xs text-[#64748B]">{k}</dt><dd className="font-medium text-[#14283F]">{v}</dd></div>)}
          </dl>
          <div><p className="font-medium text-[#14283F]">Attendance, last 30 days</p><p className="text-[#475569]">{d.attendance_30d.marked === 0 ? "No attendance marked yet." : `${pctLabel(Math.round((d.attendance_30d.present / d.attendance_30d.marked) * 100))} present · ${d.attendance_30d.absent} absent · ${d.attendance_30d.excused} excused`}</p></div>
          <div><p className="font-medium text-[#14283F]">Marks</p>{d.marks.length === 0 ? <p className="text-[#64748B]">No marks entered yet.</p> : <ul className="divide-y divide-[#E2E8F0]">{d.marks.map((m, i) => <li key={i} className="flex justify-between py-1.5"><span>{m.term} · {m.subject}</span><span className="font-medium">{m.flag !== "present" ? m.flag.replace("_", " ") : `${m.total ?? "–"}${m.grade ? ` (${m.grade})` : ""}`}</span></li>)}</ul>}</div>
          {d.open_leave.length > 0 ? <div><p className="font-medium text-[#14283F]">Leave</p><ul className="text-[#475569]">{d.open_leave.map((l, i) => <li key={i}>{l.from_date} to {l.to_date} · {l.status}</li>)}</ul></div> : null}
        </div>
      )}
    </Modal>
  );
}

export function AttendanceScreen({ state }: { state: ClassesState }) {
  const [sel, setSel] = useState("");
  const cls = pickClass(state.classes, sel);
  const roster = useResource((s) => (cls ? api.roster(cls.section_id, { signal: s }) : Promise.resolve(null)), [cls?.section_id]);
  if (state.error && !state.data) return <Load error={state.error} retry={state.reload} />;
  if (!state.data) return <Skeleton />;
  if (!cls) return <NoClasses />;
  return (
    <>
      <ScreenHeader title="Attendance" description="Take today's roll call. You can change it until the school locks the day." />
      <ClassPicker state={state} value={cls.section_id} onChange={setSel} />
      {roster.error && !roster.data ? <Load error={roster.error} retry={roster.reload} /> : !roster.data ? <Skeleton /> : roster.data.items.length === 0 ? <EmptyNote>No students in this class.</EmptyNote> : <RollCall key={cls.section_id} cls={cls} sessionId={state.sessionId} roster={roster.data.items} onSaved={roster.reload} />}
    </>
  );
}
function RollCall({ cls, sessionId, roster, onSaved }: { cls: TeacherClass; sessionId: string | null; roster: Array<{ student_id: string; full_name: string; roll_no: number | null; attendance_today: string | null; on_approved_leave: boolean }>; onSaved: () => void }) {
  const [choices, setChoices] = useState<Record<string, string>>(() => startingRollCall(roster));
  const act = useAction(); const note = useNotice();
  const sum = rollCallSummary(choices);
  const save = () => void act.run(async () => {
    if (!sessionId) throw new Error("There is no active academic session.");
    await api.markAttendance({ academic_session_id: sessionId, section_id: cls.section_id, attendance_date: todayIst(), mode: "daily", records: roster.map((s) => ({ student_id: s.student_id, status: choices[s.student_id] })) });
    note.say("Attendance saved."); onSaved();
  });
  return (
    <>
      {note.node}{act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#475569]"><span>{sum.present} present · {sum.absent} absent · {sum.late} late · {sum.half_day} half day · {sum.excused} excused</span>
        <span className="flex gap-2"><Btn variant="secondary" small onClick={() => setChoices(Object.fromEntries(roster.map((s) => [s.student_id, "present"])))}>Mark all present</Btn><Btn onClick={save} busy={act.busy}>Save attendance</Btn></span></div>
      <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{roster.map((s) => (
        <li key={s.student_id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm"><span className="font-medium text-[#14283F]">{s.roll_no ? `${s.roll_no}. ` : ""}{s.full_name}{s.on_approved_leave ? <span className="ml-2 text-xs font-normal text-sky-700">approved leave</span> : null}</span>
          <span className="flex flex-wrap gap-1" role="group" aria-label={`Attendance for ${s.full_name}`}>{ATTENDANCE_CHOICES.map(([k, l]) => <button key={k} type="button" aria-pressed={choices[s.student_id] === k} onClick={() => setChoices({ ...choices, [s.student_id]: k })} className={`rounded-md border px-2 py-1 text-xs ${choices[s.student_id] === k ? "border-[#167C80] bg-[#167C80] text-white" : "border-[#E2E8F0] bg-white text-[#14283F] hover:border-[#167C80]"}`}>{l}</button>)}</span></li>
      ))}</ul>
    </>
  );
}
