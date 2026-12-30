"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import {
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  Layers,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  formatShortDate,
  isValidAcademicCode,
  labelFor,
  m5Fetch,
  validateSessionInput,
  type AcademicClass,
  type AcademicSection,
  type AcademicSession,
  type AcademicSubject,
  type AcademicWing,
  type ExamTermRow,
  type SubjectType,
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
  AcadTable,
  AcadTd,
  m5BtnDanger,
  m5BtnGhost,
  m5BtnGold,
  m5BtnPrimary,
  m5Input,
} from "./AcademicsUI";

type StructureTab = "sessions" | "classes" | "subjects" | "terms";

export function StructureConsole({
  directory,
  role,
}: {
  directory: AcademicDirectory;
  role: string;
}) {
  const canManage = role === "principal" || role === "admin_staff" || role === "trustee";
  const [tab, setTab] = useState<StructureTab>("sessions");
  const [sessions, setSessions] = useState<AcademicSession[]>(directory.sessions);
  const [wings, setWings] = useState<AcademicWing[]>(directory.wings);
  const [classes, setClasses] = useState<AcademicClass[]>(directory.classes);
  const [sections, setSections] = useState<AcademicSection[]>(directory.sections);
  const [subjects, setSubjects] = useState<AcademicSubject[]>(directory.subjects);
  const [terms, setTerms] = useState<ExamTermRow[]>([]);
  const [alert, setAlert] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Modals
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [showWingModal, setShowWingModal] = useState(false);
  const [showClassModal, setShowClassModal] = useState(false);
  const [showSectionModal, setShowSectionModal] = useState(false);
  const [showSubjectModal, setShowSubjectModal] = useState(false);
  const [showTermModal, setShowTermModal] = useState(false);

  // Forms
  const [sessName, setSessName] = useState("2026-27");
  const [sessStart, setSessStart] = useState("2026-04-01");
  const [sessEnd, setSessEnd] = useState("2027-03-31");

  const [wingName, setWingName] = useState("");
  const [wingOrder, setWingOrder] = useState("0");

  const [clsName, setClsName] = useState("");
  const [clsCode, setClsCode] = useState("");
  const [clsWingId, setClsWingId] = useState("");
  const [clsOrder, setClsOrder] = useState("0");

  const [secClassId, setSecClassId] = useState(directory.classes[0]?.id ?? "");
  const [secName, setSecName] = useState("A");
  const [secCapacity, setSecCapacity] = useState("40");
  const [secRoom, setSecRoom] = useState("");

  const [subName, setSubName] = useState("");
  const [subCode, setSubCode] = useState("");
  const [subType, setSubType] = useState<SubjectType>("core");

  const [termSessionId, setTermSessionId] = useState(directory.activeSessionId ?? "");
  const [termName, setTermName] = useState("");
  const [termStart, setTermStart] = useState("");
  const [termEnd, setTermEnd] = useState("");

  const refreshAll = useCallback(async () => {
    const [s, w, c, sec, sub, trm] = await Promise.all([
      m5Fetch<{ items: AcademicSession[] }>("/api/v1/academics/sessions?limit=50"),
      m5Fetch<{ items: AcademicWing[] }>("/api/v1/academics/wings?limit=100"),
      m5Fetch<{ items: AcademicClass[] }>("/api/v1/academics/classes?limit=200"),
      m5Fetch<{ items: AcademicSection[] }>("/api/v1/academics/sections?limit=500"),
      m5Fetch<{ items: AcademicSubject[] }>("/api/v1/academics/subjects?limit=300"),
      m5Fetch<{ items: ExamTermRow[] }>("/api/v1/exams/terms"),
    ]);
    if (s.ok) setSessions(s.data.items ?? []);
    if (w.ok) setWings(w.data.items ?? []);
    if (c.ok) setClasses(c.data.items ?? []);
    if (sec.ok) setSections(sec.data.items ?? []);
    if (sub.ok) setSubjects(sub.data.items ?? []);
    if (trm.ok) setTerms(trm.data.items ?? []);
  }, []);

  useEffect(() => {
    void m5Fetch<{ items: ExamTermRow[] }>("/api/v1/exams/terms").then((r) => {
      if (r.ok) setTerms(r.data.items ?? []);
    });
  }, []);

  const wingMap = Object.fromEntries(wings.map((w) => [w.id, w.name]));
  const sessionMap = Object.fromEntries(sessions.map((s) => [s.id, s.name]));

  async function createSession(e: FormEvent) {
    e.preventDefault();
    const err = validateSessionInput({ name: sessName, starts_on: sessStart, ends_on: sessEnd });
    if (err) {
      setAlert({ tone: "bad", text: err });
      return;
    }
    setBusy(true);
    const res = await m5Fetch<AcademicSession>("/api/v1/academics/sessions", {
      method: "POST",
      body: JSON.stringify({ name: sessName.trim(), starts_on: sessStart, ends_on: sessEnd }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowSessionModal(false);
    setAlert({ tone: "ok", text: `Session "${sessName.trim()}" created.` });
    await refreshAll();
  }

  async function activateSession(id: string, name: string) {
    if (!window.confirm(`Activate session "${name}"? The currently active session will be archived atomically.`)) return;
    setBusy(true);
    const res = await m5Fetch(`/api/v1/academics/sessions/${id}/activate`, { method: "POST" });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({ tone: "ok", text: `Session "${name}" is now active.` });
    await refreshAll();
  }

  async function deleteEntity(segment: string, id: string, label: string) {
    if (!window.confirm(`Delete "${label}"? Linked records may prevent deletion.`)) return;
    setBusy(true);
    const res = await m5Fetch(`/api/v1/academics/${segment}/${id}`, { method: "DELETE" });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({ tone: "ok", text: `Removed "${label}".` });
    await refreshAll();
  }

  async function createWing(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await m5Fetch("/api/v1/academics/wings", {
      method: "POST",
      body: JSON.stringify({ name: wingName.trim(), sort_order: Number(wingOrder) || 0 }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowWingModal(false);
    setWingName("");
    setAlert({ tone: "ok", text: "Academic wing added." });
    await refreshAll();
  }

  async function createClass(e: FormEvent) {
    e.preventDefault();
    if (!isValidAcademicCode(clsCode)) {
      return setAlert({ tone: "bad", text: "Class code must use letters, digits, - or _ only (max 32 chars)." });
    }
    setBusy(true);
    const res = await m5Fetch("/api/v1/academics/classes", {
      method: "POST",
      body: JSON.stringify({
        name: clsName.trim(),
        code: clsCode.trim().toUpperCase(),
        wing_id: clsWingId || null,
        sort_order: Number(clsOrder) || 0,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowClassModal(false);
    setClsName("");
    setClsCode("");
    setAlert({ tone: "ok", text: "Class created." });
    await refreshAll();
  }

  async function createSection(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await m5Fetch("/api/v1/academics/sections", {
      method: "POST",
      body: JSON.stringify({
        class_id: secClassId,
        name: secName.trim(),
        capacity: secCapacity ? Number(secCapacity) : null,
        room_label: secRoom.trim() || null,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowSectionModal(false);
    setSecRoom("");
    setAlert({ tone: "ok", text: "Section added." });
    await refreshAll();
  }

  async function createSubject(e: FormEvent) {
    e.preventDefault();
    if (!isValidAcademicCode(subCode)) {
      return setAlert({ tone: "bad", text: "Subject code must use letters, digits, - or _ only." });
    }
    setBusy(true);
    const res = await m5Fetch("/api/v1/academics/subjects", {
      method: "POST",
      body: JSON.stringify({
        name: subName.trim(),
        code: subCode.trim().toUpperCase(),
        subject_type: subType,
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowSubjectModal(false);
    setSubName("");
    setSubCode("");
    setAlert({ tone: "ok", text: "Subject created." });
    await refreshAll();
  }

  async function createTerm(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await m5Fetch("/api/v1/exams/terms", {
      method: "POST",
      body: JSON.stringify({
        academic_session_id: termSessionId,
        name: termName.trim(),
        ...(termStart ? { starts_on: termStart } : {}),
        ...(termEnd ? { ends_on: termEnd } : {}),
      }),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setShowTermModal(false);
    setTermName("");
    setAlert({ tone: "ok", text: "Academic / exam term created via M9 contract." });
    await refreshAll();
  }

  async function seedDefault() {
    setBusy(true);
    const res = await m5Fetch<{ classes_added: number; sections_added: number }>("/api/v1/academics/seed-default", {
      method: "POST",
      body: JSON.stringify({}),
    });
    setBusy(false);
    if (!res.ok) return setAlert({ tone: "bad", text: res.error });
    setAlert({
      tone: "ok",
      text: `Default K-12 structure seeded (${res.data.classes_added} classes, ${res.data.sections_added} sections added).`,
    });
    await refreshAll();
  }

  return (
    <div className="space-y-6">
      <AcadHero
        eyebrow="Module 5 · Academic Structure"
        title="Sessions, Terms, Classes, Sections & Subjects"
        subtitle="Configure the school's academic calendar years, wings, grade levels, room capacities, subject catalog, and M9 exam terms."
        actions={
          canManage ? (
            <button type="button" onClick={seedDefault} disabled={busy} className={m5BtnGold}>
              <Sparkles className="h-4 w-4" />
              Seed Default Indian K-12
            </button>
          ) : null
        }
      />

      <AcademicsSubNav />

      {alert ? <AcadAlert tone={alert.tone} text={alert.text} onDismiss={() => setAlert(null)} /> : null}

      {/* Section Switcher */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: "sessions", label: `Academic Sessions (${sessions.length})`, icon: CalendarDays },
            { id: "classes", label: `Wings, Classes & Sections (${classes.length}/${sections.length})`, icon: Layers },
            { id: "subjects", label: `Subjects Catalog (${subjects.length})`, icon: BookOpen },
            { id: "terms", label: `Academic & Exam Terms (${terms.length})`, icon: Building2 },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                tab === t.id
                  ? "bg-[#0B1B3B] text-white shadow-sm"
                  : "border border-slate-200 bg-white/80 text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: SESSIONS */}
      {tab === "sessions" ? (
        <AcadCard
          title="Academic Sessions"
          subtitle="Indian academic years typically run April 1 to March 31. Activating a session atomically archives the prior active year."
          actions={
            canManage ? (
              <button type="button" onClick={() => setShowSessionModal(true)} className={m5BtnPrimary}>
                <Plus className="h-4 w-4" />
                New Session
              </button>
            ) : null
          }
        >
          {sessions.length === 0 ? (
            <AcadEmpty
              icon={<CalendarDays className="h-5 w-5" />}
              title="No academic sessions configured"
              description="Create your first academic year (e.g. 2026-27) or use Seed Default Indian K-12."
            />
          ) : (
            <AcadTable head={["Session", "Window", "Status", "Actions"]}>
              {sessions.map((s) => {
                const active = Boolean(s.is_active) || s.status === "active";
                return (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <AcadTd className="font-semibold text-[#0B1B3B]">{s.name}</AcadTd>
                    <AcadTd>
                      {formatShortDate(s.starts_on)} → {formatShortDate(s.ends_on)}
                    </AcadTd>
                    <AcadTd>
                      <AcadPill tone={active ? "ok" : s.status === "archived" ? "neutral" : "gold"}>
                        {active ? "Active" : s.status ?? "Upcoming"}
                      </AcadPill>
                    </AcadTd>
                    <AcadTd>
                      <div className="flex flex-wrap gap-2">
                        {canManage && !active ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void activateSession(s.id, s.name)}
                            className={m5BtnGhost}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            Activate
                          </button>
                        ) : null}
                        {canManage && !active ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void deleteEntity("sessions", s.id, s.name)}
                            className={m5BtnDanger}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        ) : null}
                      </div>
                    </AcadTd>
                  </tr>
                );
              })}
            </AcadTable>
          )}
        </AcadCard>
      ) : null}

      {/* TAB 2: WINGS, CLASSES & SECTIONS */}
      {tab === "classes" ? (
        <div className="space-y-6">
          <AcadCard
            title="Academic Wings"
            subtitle="Group grades into Pre-Primary, Primary, Middle, Secondary, and Senior Secondary wings"
            actions={
              canManage ? (
                <button type="button" onClick={() => setShowWingModal(true)} className={m5BtnGhost}>
                  <Plus className="h-4 w-4" />
                  Add Wing
                </button>
              ) : null
            }
          >
            {wings.length === 0 ? (
              <p className="text-xs text-slate-500">No wings configured yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {wings.map((w) => (
                  <span
                    key={w.id}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#0B1B3B]"
                  >
                    {w.name}
                    <span className="font-mono text-[11px] text-slate-400">#{w.sort_order}</span>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => void deleteEntity("wings", w.id, w.name)}
                        className="text-slate-400 hover:text-rose-600"
                        aria-label={`Delete ${w.name}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </span>
                ))}
              </div>
            )}
          </AcadCard>

          <AcadCard
            title="Classes & Sections"
            subtitle="Each class can hold multiple sections with room labels and seating capacities"
            actions={
              canManage ? (
                <>
                  <button type="button" onClick={() => setShowClassModal(true)} className={m5BtnPrimary}>
                    <Plus className="h-4 w-4" />
                    Add Class
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (!secClassId && classes[0]) setSecClassId(classes[0].id);
                      setShowSectionModal(true);
                    }}
                    disabled={classes.length === 0}
                    className={m5BtnGhost}
                  >
                    <Plus className="h-4 w-4" />
                    Add Section
                  </button>
                </>
              ) : null
            }
          >
            {classes.length === 0 ? (
              <AcadEmpty
                icon={<Layers className="h-5 w-5" />}
                title="No classes found"
                description="Add classes individually or run Seed Default Indian K-12 to generate Nursery through Class 12."
              />
            ) : (
              <AcadTable head={["Class", "Code", "Wing", "Sections (Capacity & Room)", "Actions"]}>
                {classes.map((c) => {
                  const classSecs = sections.filter((s) => s.class_id === c.id);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <AcadTd className="font-semibold text-[#0B1B3B]">{c.name}</AcadTd>
                      <AcadTd className="font-mono text-xs">{c.code}</AcadTd>
                      <AcadTd>{labelFor(wingMap, c.wing_id)}</AcadTd>
                      <AcadTd>
                        <div className="flex flex-wrap gap-1.5">
                          {classSecs.length === 0 ? (
                            <span className="text-xs text-slate-400">No sections</span>
                          ) : (
                            classSecs.map((sec) => (
                              <span
                                key={sec.id}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700"
                              >
                                <strong className="text-[#0B1B3B]">{sec.name}</strong>
                                {sec.capacity ? <span className="text-slate-400">({sec.capacity})</span> : null}
                                {sec.room_label ? <span className="text-slate-500">· {sec.room_label}</span> : null}
                                {canManage ? (
                                  <button
                                    type="button"
                                    onClick={() => void deleteEntity("sections", sec.id, `${c.name} ${sec.name}`)}
                                    className="text-slate-400 hover:text-rose-600"
                                    aria-label={`Delete section ${sec.name}`}
                                  >
                                    ×
                                  </button>
                                ) : null}
                              </span>
                            ))
                          )}
                        </div>
                      </AcadTd>
                      <AcadTd>
                        {canManage ? (
                          <button
                            type="button"
                            onClick={() => void deleteEntity("classes", c.id, c.name)}
                            className={m5BtnDanger}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        ) : (
                          "—"
                        )}
                      </AcadTd>
                    </tr>
                  );
                })}
              </AcadTable>
            )}
          </AcadCard>
        </div>
      ) : null}

      {/* TAB 3: SUBJECTS */}
      {tab === "subjects" ? (
        <AcadCard
          title="Subjects Catalog"
          subtitle="Core, elective, language, and co-scholastic subjects available for class-wise allocation"
          actions={
            canManage ? (
              <button type="button" onClick={() => setShowSubjectModal(true)} className={m5BtnPrimary}>
                <Plus className="h-4 w-4" />
                Add Subject
              </button>
            ) : null
          }
        >
          {subjects.length === 0 ? (
            <AcadEmpty
              icon={<BookOpen className="h-5 w-5" />}
              title="No subjects configured"
              description="Add school subjects or seed the default CBSE K-12 catalog."
            />
          ) : (
            <AcadTable head={["Subject Name", "Code", "Type", "Actions"]}>
              {subjects.map((sub) => (
                <tr key={sub.id} className="hover:bg-slate-50/70">
                  <AcadTd className="font-semibold text-[#0B1B3B]">{sub.name}</AcadTd>
                  <AcadTd className="font-mono text-xs">{sub.code}</AcadTd>
                  <AcadTd>
                    <AcadPill
                      tone={
                        sub.subject_type === "core"
                          ? "navy"
                          : sub.subject_type === "language"
                            ? "gold"
                            : sub.subject_type === "elective"
                              ? "ok"
                              : "neutral"
                      }
                    >
                      {sub.subject_type.replace("_", " ")}
                    </AcadPill>
                  </AcadTd>
                  <AcadTd>
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => void deleteEntity("subjects", sub.id, sub.name)}
                        className={m5BtnDanger}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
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
      ) : null}

      {/* TAB 4: TERMS (M9 Integration) */}
      {tab === "terms" ? (
        <AcadCard
          title="Academic & Examination Terms (M9 Contract)"
          subtitle="Terms are managed directly through /api/v1/exams/terms so assessment calendars stay unified across M5 and M9"
          actions={
            canManage ? (
              <button type="button" onClick={() => setShowTermModal(true)} className={m5BtnPrimary}>
                <Plus className="h-4 w-4" />
                Add Term
              </button>
            ) : null
          }
        >
          {terms.length === 0 ? (
            <AcadEmpty
              icon={<Building2 className="h-5 w-5" />}
              title="No academic terms found"
              description="Create Term 1, Half-Yearly, or Annual Exam terms linked to an academic session."
            />
          ) : (
            <AcadTable head={["Term Name", "Session", "Dates", "Status"]}>
              {terms.map((t) => (
                <tr key={t.id} className="hover:bg-slate-50/70">
                  <AcadTd className="font-semibold text-[#0B1B3B]">{t.name}</AcadTd>
                  <AcadTd>{labelFor(sessionMap, t.academic_session_id)}</AcadTd>
                  <AcadTd>
                    {formatShortDate(t.starts_on)} → {formatShortDate(t.ends_on)}
                  </AcadTd>
                  <AcadTd>
                    <AcadPill tone={t.status === "published" ? "ok" : "gold"}>{t.status ?? "active"}</AcadPill>
                  </AcadTd>
                </tr>
              ))}
            </AcadTable>
          )}
        </AcadCard>
      ) : null}

      {/* MODALS */}
      {showSessionModal ? (
        <AcadModal title="Create Academic Session" onClose={() => setShowSessionModal(false)}>
          <form onSubmit={createSession} className="space-y-4">
            <AcadField label="Session Name *" hint="3–40 characters, e.g. 2026-27">
              <input className={m5Input} value={sessName} onChange={(e) => setSessName(e.target.value)} required />
            </AcadField>
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Starts On *">
                <input type="date" className={m5Input} value={sessStart} onChange={(e) => setSessStart(e.target.value)} required />
              </AcadField>
              <AcadField label="Ends On *">
                <input type="date" className={m5Input} value={sessEnd} onChange={(e) => setSessEnd(e.target.value)} required />
              </AcadField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowSessionModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Create Session</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showWingModal ? (
        <AcadModal title="Add Academic Wing" onClose={() => setShowWingModal(false)}>
          <form onSubmit={createWing} className="space-y-4">
            <AcadField label="Wing Name *" hint="e.g. Primary Wing, Senior Secondary">
              <input className={m5Input} value={wingName} onChange={(e) => setWingName(e.target.value)} required />
            </AcadField>
            <AcadField label="Sort Order">
              <input type="number" min={0} max={999} className={m5Input} value={wingOrder} onChange={(e) => setWingOrder(e.target.value)} />
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowWingModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Wing</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showClassModal ? (
        <AcadModal title="Add Class" onClose={() => setShowClassModal(false)}>
          <form onSubmit={createClass} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Class Name *" hint="e.g. Class 10">
                <input className={m5Input} value={clsName} onChange={(e) => setClsName(e.target.value)} required />
              </AcadField>
              <AcadField label="Code *" hint="e.g. CLS10">
                <input className={m5Input} value={clsCode} onChange={(e) => setClsCode(e.target.value)} required />
              </AcadField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Wing">
                <select className={m5Input} value={clsWingId} onChange={(e) => setClsWingId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {wings.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
              </AcadField>
              <AcadField label="Sort Order">
                <input type="number" min={0} max={999} className={m5Input} value={clsOrder} onChange={(e) => setClsOrder(e.target.value)} />
              </AcadField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowClassModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Create Class</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showSectionModal ? (
        <AcadModal title="Add Section" onClose={() => setShowSectionModal(false)}>
          <form onSubmit={createSection} className="space-y-4">
            <AcadField label="Class *">
              <select className={m5Input} value={secClassId} onChange={(e) => setSecClassId(e.target.value)} required>
                <option value="">Select class…</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </AcadField>
            <div className="grid gap-3 sm:grid-cols-3">
              <AcadField label="Section Name *">
                <input className={m5Input} value={secName} onChange={(e) => setSecName(e.target.value)} required />
              </AcadField>
              <AcadField label="Capacity">
                <input type="number" min={1} max={200} className={m5Input} value={secCapacity} onChange={(e) => setSecCapacity(e.target.value)} />
              </AcadField>
              <AcadField label="Room Label">
                <input className={m5Input} value={secRoom} onChange={(e) => setSecRoom(e.target.value)} placeholder="e.g. B-204" />
              </AcadField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowSectionModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Add Section</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showSubjectModal ? (
        <AcadModal title="Add Subject" onClose={() => setShowSubjectModal(false)}>
          <form onSubmit={createSubject} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Subject Name *">
                <input className={m5Input} value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="e.g. Mathematics" required />
              </AcadField>
              <AcadField label="Subject Code *">
                <input className={m5Input} value={subCode} onChange={(e) => setSubCode(e.target.value)} placeholder="e.g. MATH" required />
              </AcadField>
            </div>
            <AcadField label="Subject Type *">
              <select className={m5Input} value={subType} onChange={(e) => setSubType(e.target.value as SubjectType)}>
                <option value="core">Core</option>
                <option value="language">Language</option>
                <option value="elective">Elective</option>
                <option value="co_scholastic">Co-Scholastic</option>
              </select>
            </AcadField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowSubjectModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Save Subject</button>
            </div>
          </form>
        </AcadModal>
      ) : null}

      {showTermModal ? (
        <AcadModal title="Add Academic / Exam Term (M9)" onClose={() => setShowTermModal(false)}>
          <form onSubmit={createTerm} className="space-y-4">
            <AcadField label="Academic Session *">
              <select className={m5Input} value={termSessionId} onChange={(e) => setTermSessionId(e.target.value)} required>
                <option value="">Select session…</option>
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </AcadField>
            <AcadField label="Term Name *" hint="e.g. Term 1 (Half-Yearly)">
              <input className={m5Input} value={termName} onChange={(e) => setTermName(e.target.value)} required />
            </AcadField>
            <div className="grid gap-3 sm:grid-cols-2">
              <AcadField label="Starts On">
                <input type="date" className={m5Input} value={termStart} onChange={(e) => setTermStart(e.target.value)} />
              </AcadField>
              <AcadField label="Ends On">
                <input type="date" className={m5Input} value={termEnd} onChange={(e) => setTermEnd(e.target.value)} />
              </AcadField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowTermModal(false)} className={m5BtnGhost}>Cancel</button>
              <button type="submit" disabled={busy} className={m5BtnPrimary}>Create Term</button>
            </div>
          </form>
        </AcadModal>
      ) : null}
    </div>
  );
}
