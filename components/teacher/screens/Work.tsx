"use client";

import { useMemo, useState } from "react";
import { api } from "../api";
import type { LessonPlan, MarksStatusRow, TeacherClass } from "../types";
import { ClassPicker, Load, NoClasses, Skeleton, pickClass, type ClassesState } from "./Classes";
import { DAYS, SHORT_DAYS, clock } from "@/lib/modules/family/ui-logic";
import { LEAVE_TYPE_LABEL, checkLessonDraft, checkMarkDraft, checkStaffLeave, marksProgress, numOrNull, todayIst, type MarkDraft } from "@/lib/modules/teacher/ui-logic";
import { Banner, Btn, EmptyNote, Modal, Panel, ScreenHeader, SelectField, Status, TextAreaField, TextField, day, useAction, useNotice, useResource, when } from "@/components/inventory-procurement/kit";

export function TimetableScreen() {
  const [date, setDate] = useState<string | null>(null);
  const r = useResource((s) => api.timetable(date, { signal: s }), [date]);
  const t = r.data;
  const periods = useMemo(() => [...new Set((t?.slots ?? []).map((s) => s.period_no))].sort((a, b) => a - b), [t]);
  const days = useMemo(() => [...new Set((t?.slots ?? []).map((s) => s.day_of_week))].sort((a, b) => a - b), [t]);
  const bell = new Map((t?.periods ?? []).map((p) => [p.period_no, p]));
  return (
    <>
      <ScreenHeader title="My timetable" description={t ? `Week of ${day(t.week_start)}` : undefined} actions={<><Btn variant="secondary" small onClick={() => setDate(shift(t?.week_start ?? todayIst(), -7))}>Previous week</Btn><Btn variant="secondary" small onClick={() => setDate(null)}>This week</Btn><Btn variant="secondary" small onClick={() => setDate(shift(t?.week_start ?? todayIst(), 7))}>Next week</Btn></>} />
      {r.error && !t ? <Load error={r.error} retry={r.reload} /> : !t ? <Skeleton /> : periods.length === 0 ? <EmptyNote>No periods are assigned to you in the timetable yet.</EmptyNote> : (
        <div className="overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white"><table className="min-w-full text-sm"><caption className="sr-only">My weekly timetable</caption>
          <thead className="bg-[#F5F7F8] text-left text-xs uppercase text-[#64748B]"><tr><th scope="col" className="px-3 py-2">Period</th>{days.map((d) => <th key={d} scope="col" className="px-3 py-2"><span className="hidden sm:inline">{DAYS[d]}</span><span className="sm:hidden">{SHORT_DAYS[d]}</span></th>)}</tr></thead>
          <tbody className="divide-y divide-[#E2E8F0]">{periods.map((p) => (
            <tr key={p}><th scope="row" className="whitespace-nowrap px-3 py-2 text-left align-top font-medium text-[#14283F]">{p}{bell.get(p)?.start_time ? <span className="block text-xs font-normal text-[#64748B]">{clock(bell.get(p)?.start_time)}</span> : null}</th>
              {days.map((d) => { const s = t.slots.find((x) => x.day_of_week === d && x.period_no === p); return <td key={d} className="px-3 py-2 align-top">{s ? <><span className="font-medium text-[#14283F]">{s.subject}</span><span className="block text-xs text-[#64748B]">{s.section}{s.room ? ` · ${s.room}` : ""}</span></> : <span className="text-[#CBD5E1]" aria-label="Free">–</span>}</td>; })}</tr>
          ))}</tbody></table></div>
      )}
      {t && (t.cover_given.length > 0 || t.covered_by_other.length > 0) ? (
        <Panel title="Cover this week">
          <ul className="space-y-1 text-sm text-[#475569]">{t.cover_given.map((c, i) => <li key={`g${i}`}>You cover {c.section} {c.subject}, {day(c.date)}, period {c.period_no}</li>)}{t.covered_by_other.map((c, i) => <li key={`o${i}`}>{c.substitute} covers your period {c.period_no} on {day(c.date)}</li>)}</ul>
        </Panel>
      ) : null}
    </>
  );
}
const shift = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function MarksScreen() {
  const r = useResource((s) => api.marksStatus({ signal: s }), []);
  const [open, setOpen] = useState<MarksStatusRow | null>(null);
  const note = useNotice();
  return (
    <>
      <ScreenHeader title="Exam marks" description="Marks for the subjects and classes you teach, while marks entry is open." />
      {note.node}
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : r.data.items.length === 0 ? <EmptyNote>No exam is open for marks entry in your classes.</EmptyNote> : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{r.data.items.map((m) => (
          <li key={`${m.exam_schedule_id}${m.section_id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div><p className="font-medium text-[#14283F]">{m.term} · {m.subject} · {m.label}</p><p className="text-xs text-[#64748B]">{m.exam_date ? `Exam ${day(m.exam_date)} · ` : ""}{m.entered} of {m.students} entered{m.locked > 0 ? ` · ${m.locked} locked` : ""}</p>
              <progress className="mt-1 block h-1.5 w-40 accent-[#167C80]" max={100} value={marksProgress(m)} aria-label="Marks entered" /></div>
            <div className="flex items-center gap-2"><Status value={m.term_status} /><Btn small onClick={() => setOpen(m)} disabled={m.term_status === "moderated"}>Enter marks</Btn></div>
          </li>
        ))}</ul>
      )}
      {open ? <MarksModal row={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); note.say("Marks saved."); r.reload(); }} /> : null}
    </>
  );
}
function MarksModal({ row, onClose, onDone }: { row: MarksStatusRow; onClose: () => void; onDone: () => void }) {
  const roster = useResource((s) => api.roster(row.section_id, { signal: s }), [row.section_id]);
  const existing = useResource((s) => api.marks(row.exam_schedule_id, { signal: s }), [row.exam_schedule_id]);
  const [draft, setDraft] = useState<Record<string, MarkDraft>>({});
  const [shown, setShown] = useState(false);
  const act = useAction();
  const students = roster.data?.items ?? [];
  const old = new Map((existing.data?.items ?? []).filter((m) => m.section_id === row.section_id).map((m) => [m.student_id, m]));
  const cur = (id: string): MarkDraft => draft[id] ?? { theory: old.get(id)?.theory_marks?.toString() ?? "", internal: old.get(id)?.internal_marks?.toString() ?? "", flag: (old.get(id)?.attendance_flag as MarkDraft["flag"]) ?? "present" };
  const cap = { theory: 80, internal: 20 };
  const bad = students.map((s) => ({ s, c: checkMarkDraft(cur(s.student_id), cap) })).filter((x) => !x.c.ok);
  const save = () => { setShown(true); if (bad.length) return; void act.run(async () => {
    const marks = students.filter((s) => !old.get(s.student_id)?.is_locked && (draft[s.student_id] || old.has(s.student_id) === false && (cur(s.student_id).theory || cur(s.student_id).internal || cur(s.student_id).flag !== "present")))
      .map((s) => { const c = cur(s.student_id); return { student_id: s.student_id, section_id: row.section_id, theory_marks: numOrNull(c.theory), internal_marks: numOrNull(c.internal), attendance_flag: c.flag }; });
    if (marks.length === 0) throw new Error("Nothing to save yet. Enter at least one student's marks.");
    await api.enterMarks(row.exam_schedule_id, { marks }); onDone();
  }); };
  return (
    <Modal title={`${row.subject} · ${row.label}`} description={`${row.term}. Theory out of 80, internal out of 20 unless the school set otherwise; the server checks the limits.`} size="lg" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn onClick={save} busy={act.busy}>Save marks</Btn></>}>
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      {roster.error ? <Load error={roster.error} retry={roster.reload} /> : !roster.data ? <Skeleton /> : (
        <div className="overflow-x-auto"><table className="min-w-full text-sm"><caption className="sr-only">Marks entry</caption><thead className="text-left text-xs uppercase text-[#64748B]"><tr><th scope="col" className="py-2 pr-3">Student</th><th scope="col" className="py-2 pr-3">Theory</th><th scope="col" className="py-2 pr-3">Internal</th><th scope="col" className="py-2">Status</th></tr></thead>
          <tbody className="divide-y divide-[#E2E8F0]">{students.map((s) => { const c = cur(s.student_id); const locked = old.get(s.student_id)?.is_locked; const chk = checkMarkDraft(c, cap); const set = (p: Partial<MarkDraft>) => setDraft({ ...draft, [s.student_id]: { ...c, ...p } });
            return <tr key={s.student_id}><td className="py-1.5 pr-3 font-medium text-[#14283F]">{s.roll_no ? `${s.roll_no}. ` : ""}{s.full_name}{shown && !chk.ok ? <span role="alert" className="block text-xs font-normal text-red-700">{chk.error}</span> : null}</td>
              <td className="py-1.5 pr-3"><input aria-label={`Theory marks for ${s.full_name}`} className="w-20 rounded-md border border-[#CBD5E1] px-2 py-1" inputMode="decimal" value={c.theory} disabled={locked || c.flag !== "present"} onChange={(e) => set({ theory: e.target.value })} /></td>
              <td className="py-1.5 pr-3"><input aria-label={`Internal marks for ${s.full_name}`} className="w-20 rounded-md border border-[#CBD5E1] px-2 py-1" inputMode="decimal" value={c.internal} disabled={locked || c.flag !== "present"} onChange={(e) => set({ internal: e.target.value })} /></td>
              <td className="py-1.5"><select aria-label={`Status for ${s.full_name}`} className="rounded-md border border-[#CBD5E1] px-2 py-1" value={c.flag} disabled={locked} onChange={(e) => set({ flag: e.target.value as MarkDraft["flag"] })}><option value="present">Present</option><option value="absent">Absent</option><option value="medical_exempt">Medical exempt</option></select>{locked ? <span className="ml-2 text-xs text-[#64748B]">locked</span> : null}</td></tr>; })}</tbody></table></div>
      )}
    </Modal>
  );
}

export function HomeworkScreen({ state }: { state: ClassesState }) {
  const [sel, setSel] = useState("");
  const cls = pickClass(state.classes, sel);
  const r = useResource((s) => api.homework(cls?.section_id ?? null, { signal: s }), [cls?.section_id]);
  const [open, setOpen] = useState(false);
  const note = useNotice();
  if (state.error && !state.data) return <Load error={state.error} retry={state.reload} />;
  if (!state.data) return <Skeleton />;
  if (!cls) return <NoClasses />;
  return (
    <>
      <ScreenHeader title="Homework and assignments" description="Set work for the classes and subjects you teach." actions={<Btn onClick={() => setOpen(true)}>New homework</Btn>} />
      {note.node}
      <ClassPicker state={state} value={cls.section_id} onChange={setSel} />
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : r.data.items.length === 0 ? <EmptyNote>No homework has been set for this class.</EmptyNote> : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{r.data.items.map((h) => <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm"><span className="font-medium text-[#14283F]">{h.title}</span><span className="flex items-center gap-3 text-xs text-[#64748B]">Due {day(h.due_at)}<Status value={h.status} /></span></li>)}</ul>
      )}
      {open ? <HomeworkForm cls={cls} sessionId={state.sessionId} onClose={() => setOpen(false)} onDone={() => { setOpen(false); note.say("Homework set. Students and parents can see it."); r.reload(); }} /> : null}
    </>
  );
}
function HomeworkForm({ cls, sessionId, onClose, onDone }: { cls: TeacherClass; sessionId: string | null; onClose: () => void; onDone: () => void }) {
  const [subject, setSubject] = useState(cls.subjects[0]?.subject_id ?? ""); const [title, setTitle] = useState(""); const [text, setText] = useState(""); const [due, setDue] = useState("");
  const [shown, setShown] = useState(false); const act = useAction();
  const err = { subject: subject ? undefined : "Choose the subject.", title: title.trim() ? undefined : "Add a title.", text: text.trim() ? undefined : "Add the instructions.", due: due && due >= todayIst() ? undefined : "Choose a due date from today." };
  const send = () => { setShown(true); if (Object.values(err).some(Boolean)) return; void act.run(async () => { if (!sessionId) throw new Error("There is no active academic session."); await api.createHomework({ academic_session_id: sessionId, section_id: cls.section_id, subject_id: subject, title: title.trim(), instructions: text.trim(), due_at: new Date(`${due}T18:00:00+05:30`).toISOString() }); onDone(); }); };
  return (
    <Modal title={`New homework · ${cls.label}`} onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn onClick={send} busy={act.busy}>Set homework</Btn></>}>
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <SelectField label="Subject" value={subject} onChange={setSubject} options={cls.subjects.map((s) => ({ value: s.subject_id, label: s.name }))} error={shown ? err.subject : undefined} hint={cls.subjects.length === 0 ? "You have no subject assigned in this class, so you cannot set homework here." : undefined} required />
      <TextField label="Title" value={title} onChange={setTitle} maxLength={250} error={shown ? err.title : undefined} required />
      <TextAreaField label="Instructions" value={text} onChange={setText} rows={4} error={shown ? err.text : undefined} required />
      <TextField label="Due date" type="date" value={due} onChange={setDue} error={shown ? err.due : undefined} required />
    </Modal>
  );
}

export function LessonPlansScreen({ state }: { state: ClassesState }) {
  const [status, setStatus] = useState<string | null>(null);
  const r = useResource((s) => api.plans(status, { signal: s }), [status]);
  const [edit, setEdit] = useState<LessonPlan | "new" | null>(null);
  const act = useAction(); const note = useNotice();
  if (state.error && !state.data) return <Load error={state.error} retry={state.reload} />;
  if (!state.data) return <Skeleton />;
  const submit = (p: LessonPlan) => act.run(async () => { await api.submitPlan(p.id); note.say("Sent to the principal for review."); r.reload(); });
  const remove = (p: LessonPlan) => act.run(async () => { await api.deletePlan(p.id); note.say("Draft deleted."); r.reload(); });
  return (
    <>
      <ScreenHeader title="Lesson plans" description="Plan lessons for your classes and send them for review." actions={<Btn onClick={() => setEdit("new")} disabled={state.classes.length === 0}>New lesson plan</Btn>} />
      {note.node}{act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Status">{([[null, "All"], ["draft", "Drafts"], ["submitted", "Sent"], ["returned", "Returned"], ["approved", "Approved"]] as Array<[string | null, string]>).map(([v, l]) => <Btn key={String(v)} small variant={status === v ? "primary" : "secondary"} aria-pressed={status === v} onClick={() => setStatus(v)}>{l}</Btn>)}</div>
      {state.classes.length === 0 ? <NoClasses /> : r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : r.data.items.length === 0 ? <EmptyNote>No lesson plans here yet.</EmptyNote> : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{r.data.items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-sm">
            <div className="min-w-0"><p className="font-medium text-[#14283F]">{p.title}</p><p className="text-xs text-[#64748B]">{p.section} · {p.subject} · {day(p.plan_date)}{p.period_no ? ` · period ${p.period_no}` : ""}</p>{p.review_note ? <p className="mt-1 text-xs text-[#92600A]">Principal: {p.review_note}</p> : null}</div>
            <div className="flex flex-wrap items-center gap-2"><Status value={p.status} />
              {p.status === "draft" || p.status === "returned" ? <><Btn small variant="secondary" onClick={() => setEdit(p)}>Edit</Btn><Btn small onClick={() => submit(p)} disabled={act.busy}>Send for review</Btn></> : null}
              {p.status === "draft" ? <Btn small variant="ghost" onClick={() => remove(p)} disabled={act.busy}>Delete</Btn> : null}</div>
          </li>))}</ul>
      )}
      {edit ? <PlanForm plan={edit === "new" ? null : edit} state={state} onClose={() => setEdit(null)} onDone={(m) => { setEdit(null); note.say(m); r.reload(); }} /> : null}
    </>
  );
}
function PlanForm({ plan, state, onClose, onDone }: { plan: LessonPlan | null; state: ClassesState; onClose: () => void; onDone: (m: string) => void }) {
  const first = state.classes[0];
  const [section, setSection] = useState(plan?.section_id ?? first?.section_id ?? "");
  const cls = state.classes.find((c) => c.section_id === section);
  const [subject, setSubject] = useState(plan?.subject_id ?? cls?.subjects[0]?.subject_id ?? "");
  const [date, setDate] = useState(plan?.plan_date ?? todayIst()); const [period, setPeriod] = useState(plan?.period_no?.toString() ?? "");
  const [title, setTitle] = useState(plan?.title ?? ""); const [obj, setObj] = useState(plan?.objectives ?? ""); const [act1, setAct1] = useState(plan?.activities ?? ""); const [res, setRes] = useState(plan?.resources ?? ""); const [hw, setHw] = useState(plan?.homework_note ?? "");
  const [shown, setShown] = useState(false); const act = useAction();
  const v = checkLessonDraft({ section_id: section, subject_id: subject, plan_date: date, period_no: period, title, objectives: obj });
  const e = (k: string) => (shown ? v.errors[k] : undefined);
  const save = () => { setShown(true); if (!v.ok) return; void act.run(async () => { await api.savePlan({ ...(plan ? { id: plan.id, expected_version: plan.version } : {}), section_id: section, subject_id: subject, plan_date: date, period_no: period ? Number(period) : null, title: title.trim(), objectives: obj.trim(), activities: act1.trim() || null, resources: res.trim() || null, homework_note: hw.trim() || null }); onDone("Lesson plan saved."); }); };
  return (
    <Modal title={plan ? "Edit lesson plan" : "New lesson plan"} size="lg" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn onClick={save} busy={act.busy}>Save draft</Btn></>}>
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField label="Class" value={section} onChange={(x) => { setSection(x); setSubject(state.classes.find((c) => c.section_id === x)?.subjects[0]?.subject_id ?? ""); }} options={state.classes.map((c) => ({ value: c.section_id, label: c.label }))} error={e("section_id")} required />
        <SelectField label="Subject" value={subject} onChange={setSubject} options={(cls?.subjects ?? []).map((s) => ({ value: s.subject_id, label: s.name }))} error={e("subject_id")} required />
        <TextField label="Lesson date" type="date" value={date} onChange={setDate} error={e("plan_date")} required />
        <TextField label="Period (optional)" value={period} onChange={setPeriod} inputMode="numeric" error={e("period_no")} />
      </div>
      <TextField label="Title" value={title} onChange={setTitle} maxLength={200} error={e("title")} required />
      <TextAreaField label="Learning objectives" value={obj} onChange={setObj} error={e("objectives")} required />
      <TextAreaField label="Activities" value={act1} onChange={setAct1} />
      <TextAreaField label="Resources" value={res} onChange={setRes} rows={2} />
      <TextAreaField label="Homework note" value={hw} onChange={setHw} rows={2} />
    </Modal>
  );
}

export function PlanReviewScreen() {
  const [status, setStatus] = useState("submitted");
  const r = useResource((s) => api.reviewPlans(status, { signal: s }), [status]);
  const [target, setTarget] = useState<{ p: LessonPlan; d: "approved" | "returned" } | null>(null);
  const note = useNotice();
  return (
    <>
      <ScreenHeader title="Lesson plans" description="Plans that teachers sent for review." />
      {note.node}
      <div className="flex gap-2" role="group" aria-label="Status">{[["submitted", "Waiting"], ["approved", "Approved"], ["returned", "Returned"]].map(([v, l]) => <Btn key={v} small variant={status === v ? "primary" : "secondary"} aria-pressed={status === v} onClick={() => setStatus(v!)}>{l}</Btn>)}</div>
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : r.data.items.length === 0 ? <EmptyNote>No plans here.</EmptyNote> : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{r.data.items.map((p) => (
          <li key={p.id} className="space-y-1 px-4 py-3 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-medium text-[#14283F]">{p.title} <span className="font-normal text-[#64748B]">· {p.teacher} · {p.section} · {p.subject} · {day(p.plan_date)}</span></p>
            {p.status === "submitted" ? <span className="flex gap-2"><Btn small onClick={() => setTarget({ p, d: "approved" })}>Approve</Btn><Btn small variant="secondary" onClick={() => setTarget({ p, d: "returned" })}>Return</Btn></span> : <Status value={p.status} />}</div>
            <p className="text-[#475569]"><span className="font-medium">Objectives:</span> {p.objectives}</p>{p.activities ? <p className="text-[#475569]"><span className="font-medium">Activities:</span> {p.activities}</p> : null}{p.review_note ? <p className="text-xs text-[#64748B]">Note: {p.review_note}</p> : null}<p className="text-xs text-[#94A3B8]">Sent {when(p.submitted_at)}</p></li>))}</ul>
      )}
      {target ? <DecidePlan t={target} onClose={() => setTarget(null)} onDone={(m) => { setTarget(null); note.say(m); r.reload(); }} /> : null}
    </>
  );
}
function DecidePlan({ t, onClose, onDone }: { t: { p: LessonPlan; d: "approved" | "returned" }; onClose: () => void; onDone: (m: string) => void }) {
  const [text, setText] = useState(""); const [shown, setShown] = useState(false); const act = useAction();
  const need = t.d === "returned" && text.trim().length < 3;
  return (
    <Modal title={`${t.d === "approved" ? "Approve" : "Return"} "${t.p.title}"`} onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={act.busy} onClick={() => { setShown(true); if (need) return; void act.run(async () => { await api.decidePlan(t.p.id, t.d, text.trim()); onDone(t.d === "approved" ? "Plan approved. The teacher has been told." : "Plan returned. The teacher has been told."); }); }}>{t.d === "approved" ? "Approve" : "Return to teacher"}</Btn></>}>
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <TextAreaField label={t.d === "approved" ? "Note (optional)" : "What needs to change"} value={text} onChange={setText} maxLength={1000} required={t.d === "returned"} error={shown && need ? "Say what needs to change." : undefined} />
    </Modal>
  );
}

export function LeaveScreen({ state }: { state: ClassesState }) {
  const r = useResource((s) => api.leave({ signal: s }), []);
  const [open, setOpen] = useState(false); const act = useAction(); const note = useNotice();
  const cancel = (id: string) => act.run(async () => { await api.cancelLeave(id); note.say("Leave request cancelled."); r.reload(); });
  return (
    <>
      <ScreenHeader title="My leave" description="Apply for leave and follow your requests." actions={<Btn onClick={() => setOpen(true)} disabled={!state.sessionId}>Apply for leave</Btn>} />
      {note.node}{act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      {r.error && !r.data ? <Load error={r.error} retry={r.reload} /> : !r.data ? <Skeleton /> : r.data.items.length === 0 ? <EmptyNote>No leave requests yet.</EmptyNote> : (
        <ul className="divide-y divide-[#E2E8F0] rounded-xl border border-[#E2E8F0] bg-white">{r.data.items.map((l) => (
          <li key={l.id} className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm"><div><p className="font-medium text-[#14283F]">{LEAVE_TYPE_LABEL[l.leave_type] ?? l.leave_type} · {day(l.starts_on)}{l.ends_on !== l.starts_on ? ` to ${day(l.ends_on)}` : ""}{l.is_half_day ? " (half day)" : ""}</p><p className="text-[#475569]">{l.reason}</p>{l.review_note ? <p className="text-xs text-[#64748B]">Note: {l.review_note}</p> : null}</div>
            <div className="flex items-center gap-2"><Status value={l.status} />{l.status === "pending" ? <Btn small variant="secondary" onClick={() => cancel(l.id)} disabled={act.busy}>Cancel</Btn> : null}</div></li>))}</ul>
      )}
      {open ? <LeaveForm sessionId={state.sessionId} onClose={() => setOpen(false)} onDone={() => { setOpen(false); note.say("Leave request sent."); r.reload(); }} /> : null}
    </>
  );
}
function LeaveForm({ sessionId, onClose, onDone }: { sessionId: string | null; onClose: () => void; onDone: () => void }) {
  const t = todayIst(); const [type, setType] = useState("cl"); const [from, setFrom] = useState(t); const [to, setTo] = useState(t); const [half, setHalf] = useState(false); const [reason, setReason] = useState(""); const [shown, setShown] = useState(false);
  const act = useAction();
  const v = checkStaffLeave({ leave_type: type, starts_on: from, ends_on: to, half, reason });
  const e = (k: string) => (shown ? v.errors[k] : undefined);
  return (
    <Modal title="Apply for leave" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={act.busy} onClick={() => { setShown(true); if (!v.ok) return; void act.run(async () => { await api.applyLeave({ academic_session_id: sessionId, leave_type: type, starts_on: from, ends_on: half ? from : to, is_half_day: half, reason: reason.trim() }); onDone(); }); }}>Send request</Btn></>}>
      {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <SelectField label="Type" value={type} onChange={setType} options={Object.entries(LEAVE_TYPE_LABEL).map(([value, label]) => ({ value, label }))} error={e("leave_type")} />
      <div className="grid gap-3 sm:grid-cols-2"><TextField label="First day" type="date" value={from} onChange={(x) => { setFrom(x); if (to < x) setTo(x); }} error={e("starts_on")} required /><TextField label="Last day" type="date" value={half ? from : to} onChange={setTo} disabled={half} error={e("ends_on")} required /></div>
      <label className="flex items-center gap-2 text-sm text-[#14283F]"><input type="checkbox" checked={half} onChange={(x) => setHalf(x.target.checked)} /> Half day</label>
      <TextAreaField label="Reason" value={reason} onChange={setReason} maxLength={1000} error={e("reason")} required />
    </Modal>
  );
}
