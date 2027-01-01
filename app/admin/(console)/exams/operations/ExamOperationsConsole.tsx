"use client";

import { useEffect, useState } from "react";
import type { ExamDirectory } from "../_lib/directory";
import { examsApi, type ExamSchedule, type ExamTerm } from "../_lib/api";
import { confirmable, describeAdmit, describeAllocate, describeEvaluate, describePopulate } from "../_lib/registration";
import {
  EmptyState,
  ExamCard,
  InlineBanner,
  StatusBadge,
} from "../_components/ExamsUI";

type OpsTab = "venues" | "seating" | "admit";

export function ExamOperationsConsole({ directory }: { directory: ExamDirectory }) {
  const [tab, setTab] = useState<OpsTab>("venues");
  const [terms, setTerms] = useState<ExamTerm[]>([]);
  const [selectedTermId, setSelectedTermId] = useState("");
  const [selectedSessionId, setSelectedSessionId] = useState(directory.examSessions[0]?.id ?? "");
  const [selectedVenueId, setSelectedVenueId] = useState(directory.venues[0]?.id ?? "");
  const [selectedStaffId, setSelectedStaffId] = useState(directory.staff[0]?.id ?? "");
  const [invigilatorRole, setInvigilatorRole] = useState<"chief" | "invigilator" | "relief">(
    "invigilator",
  );
  const [seatingStrategy, setSeatingStrategy] = useState<"sequential" | "alternate_section">(
    "alternate_section",
  );
  const [lastPlanId, setLastPlanId] = useState<string>("");

  // Venue creation fields
  const [venueCode, setVenueCode] = useState("");
  const [venueName, setVenueName] = useState("");
  const [venueCapacity, setVenueCapacity] = useState(30);
  const [venueAccessible, setVenueAccessible] = useState(2);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!directory.defaultSessionId) return;
    let active = true;
    examsApi
      .listTerms(directory.defaultSessionId)
      .then((res) => {
        if (!active) return;
        setTerms(res.items ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [directory.defaultSessionId]);

  const effectiveTermId = selectedTermId || terms[0]?.id || "";

  // Exam sessions (sittings): the list from the server plus any created on this screen.
  const [extraSessions, setExtraSessions] = useState<ExamDirectory["examSessions"]>([]);
  const allSessions = [...directory.examSessions, ...extraSessions];
  const [schedOptions, setSchedOptions] = useState<{ id: string; label: string }[]>([]);
  const [newSchedId, setNewSchedId] = useState("");
  const [newStart, setNewStart] = useState("");
  const [newEnd, setNewEnd] = useState("");
  const [newBatch, setNewBatch] = useState("Batch 1");
  const [newType, setNewType] = useState<"written" | "practical" | "oral" | "online">("written");

  useEffect(() => {
    if (terms.length === 0) return;
    let live = true;
    (async () => {
      try {
        const out: { id: string; label: string }[] = [];
        for (const t of terms) {
          const res = await examsApi.listSchedules(t.id);
          for (const x of res.items) {
            const subj = directory.subjects.find((y) => y.id === x.subject_id)?.name ?? "Subject";
            const cls = directory.classes.find((y) => y.id === x.class_id)?.name ?? "Class";
            out.push({ id: x.id, label: `${t.name} · ${cls} · ${subj}${x.exam_date ? ` · ${x.exam_date}` : ""}` });
          }
        }
        if (live) setSchedOptions(out);
      } catch {
        if (live) setSchedOptions([]);
      }
    })();
    return () => {
      live = false;
    };
  }, [terms, directory.subjects, directory.classes]);

  async function handleCreateSession(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!newSchedId) {
      setError("Choose the subject exam this session is for. Add subject exams on the Overview tab first.");
      return;
    }
    const start = new Date(newStart);
    const end = new Date(newEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setError("Enter a start and an end time.");
      return;
    }
    if (end.getTime() <= start.getTime()) {
      setError("The end time must be after the start time.");
      return;
    }
    setBusy(true);
    try {
      const res = await examsApi.createSession({
        exam_schedule_id: newSchedId,
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        batch_label: newBatch.trim() || "Batch 1",
        session_type: newType,
      });
      const id = typeof res.session_id === "string" ? res.session_id : "";
      if (id) {
        setExtraSessions((prev) => [
          ...prev,
          { id, exam_schedule_id: newSchedId, starts_at: start.toISOString(), ends_at: end.toISOString(), batch_label: newBatch.trim() || "Batch 1", session_type: newType, status: "draft" },
        ]);
        setSelectedSessionId(id);
      }
      setNotice("Exam session created. You can now allocate a hall and generate the seating plan.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the exam session.");
    } finally {
      setBusy(false);
    }
  }

  async function handleUpsertVenue(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await examsApi.upsertVenue({
        code: venueCode.trim(),
        name: venueName.trim(),
        capacity: venueCapacity,
        accessible_seats: venueAccessible,
        is_active: true,
      });
      setNotice(`Venue "${venueName.trim()}" (${venueCode.trim()}) saved.`);
      setVenueCode("");
      setVenueName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save exam venue.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignRoom() {
    if (!selectedSessionId || !selectedVenueId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await examsApi.assignRoom(selectedSessionId, {
        venue_id: selectedVenueId,
        required_invigilators: 1,
      });
      setNotice("Exam venue allocated to session.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not allocate venue.");
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateSeating() {
    if (!selectedSessionId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await examsApi.generateSeatingPlan(selectedSessionId, seatingStrategy);
      const pid = typeof res.plan_id === "string" ? res.plan_id : typeof res.id === "string" ? res.id : "";
      if (pid) setLastPlanId(pid);
      setNotice(`Deterministic seating plan generated (${seatingStrategy.replace("_", " ")}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not generate seating plan.");
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishSeating() {
    if (!lastPlanId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await examsApi.publishSeatingPlan(lastPlanId);
      setNotice("Seating plan published.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish seating plan.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignInvigilator(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSessionId || !selectedVenueId || !selectedStaffId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await examsApi.assignInvigilator(selectedSessionId, {
        venue_id: selectedVenueId,
        staff_id: selectedStaffId,
        role: invigilatorRole,
      });
      setNotice("Invigilator duty assigned.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign invigilator.");
    } finally {
      setBusy(false);
    }
  }

  type RegRow = { id: string; student_id: string; class_id: string | null; student_name: string | null; roll_number: string | null; status: string; eligibility_status: string; subjects: { exam_schedule_id: string; is_mandatory: boolean }[] };
  const [regs, setRegs] = useState<RegRow[]>([]);

  // Subject registration: which subject exams each student sits (step 2 of the exam lifecycle).
  const [termSchedules, setTermSchedules] = useState<ExamSchedule[]>([]);
  const [editRegId, setEditRegId] = useState<string | null>(null);
  const [editSel, setEditSel] = useState<Set<string>>(new Set());
  const [editReason, setEditReason] = useState("");
  const subjectName = (sch: ExamSchedule) => directory.subjects.find((y) => y.id === sch.subject_id)?.name ?? "Subject";
  const editReg = regs.find((r) => r.id === editRegId) ?? null;
  const editOptions = editReg ? termSchedules.filter((x) => x.class_id === editReg.class_id) : [];

  function openSubjects(r: RegRow) {
    setEditRegId(r.id);
    setEditSel(new Set(r.subjects.map((x) => x.exam_schedule_id)));
    setEditReason("");
    setError(null);
    setNotice(null);
  }

  async function handleSaveSubjects() {
    if (!editReg) return;
    const mandatory = new Set(editReg.subjects.filter((x) => x.is_mandatory).map((x) => x.exam_schedule_id));
    const chosen = [...new Set([...editSel, ...mandatory])];
    if (chosen.length === 0) {
      setError("Choose at least one subject.");
      return;
    }
    if (editReason.trim().length < 5) {
      setError("Give a reason of at least 5 characters for changing this student's subjects.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await examsApi.setRegistrationSubjects(editReg.id, chosen, editReason.trim());
      const elig = typeof res.eligibility_status === "string" && res.eligibility_status !== "unevaluated" ? ` Eligibility is now: ${res.eligibility_status}.` : "";
      setNotice(`Subjects saved for ${editReg.student_name ?? "the student"}.${elig}`);
      setEditRegId(null);
      await loadRegs(effectiveTermId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the subjects.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAllocateCandidates() {
    if (!selectedSessionId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const out = describeAllocate(await examsApi.allocateSessionCandidates(selectedSessionId));
      if (out.ok) setNotice(out.message);
      else setError(out.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add candidates to the session.");
    } finally {
      setBusy(false);
    }
  }

  async function loadRegs(termId: string) {
    try {
      const res = await examsApi.listRegistrations(termId);
      setRegs(res.items ?? []);
    } catch {
      setRegs([]);
    }
  }

  useEffect(() => {
    if (!effectiveTermId || tab !== "admit") return;
    let live = true;
    examsApi
      .listRegistrations(effectiveTermId)
      .then((res) => {
        if (live) setRegs(res.items ?? []);
      })
      .catch(() => {
        if (live) setRegs([]);
      });
    examsApi
      .listSchedules(effectiveTermId)
      .then((res) => {
        if (live) setTermSchedules(res.items ?? []);
      })
      .catch(() => {
        if (live) setTermSchedules([]);
      });
    return () => {
      live = false;
    };
  }, [effectiveTermId, tab]);

  async function handleTermAction(action: "populate" | "evaluate" | "confirm" | "admit") {
    if (!effectiveTermId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (action === "populate") {
        setNotice(describePopulate(await examsApi.populateRegistrations(effectiveTermId)));
      } else if (action === "evaluate") {
        setNotice(describeEvaluate(await examsApi.evaluateTermRegistrations(effectiveTermId)));
      } else if (action === "confirm") {
        const todo = confirmable(regs);
        if (todo.length === 0) {
          setError("No candidates are waiting to be confirmed. Populate candidates and evaluate eligibility first.");
          return;
        }
        let done = 0;
        let blocked = 0;
        for (const r of todo) {
          const res = await examsApi.confirmRegistration(r.id);
          if (res.status === "confirmed") done += 1;
          else blocked += 1;
        }
        setNotice(`${done} candidate${done === 1 ? "" : "s"} confirmed${blocked > 0 ? `, ${blocked} could not be confirmed` : ""}. You can generate admit cards now.`);
      } else {
        const out = describeAdmit(await examsApi.generateAdmitCards(effectiveTermId));
        if (out.ok) setNotice(out.message);
        else setError(out.message);
      }
      await loadRegs(effectiveTermId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="ex-hero">
        <div className="ex-hero-inner">
          <div>
            <div className="ex-eyebrow">Venues · Deterministic Seating · Invigilation · Admit Cards</div>
            <h1 className="mt-1 text-2xl font-bold tracking-tight text-white">
              Examination Operations &amp; Hall Logistics
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-200">
              Manage examination halls, room allocation, deterministic seating plans, invigilator
              rosters, candidate eligibility checks, and admit-card generation.
            </p>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap gap-2 ex-no-print">
        <button
          type="button"
          onClick={() => setTab("venues")}
          className={`ex-btn ${tab === "venues" ? "ex-btn-primary" : "ex-btn-secondary"}`}
        >
          Venues &amp; Room Allocation ({directory.venues.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("seating")}
          className={`ex-btn ${tab === "seating" ? "ex-btn-primary" : "ex-btn-secondary"}`}
        >
          Seating Plans &amp; Invigilators
        </button>
        <button
          type="button"
          onClick={() => setTab("admit")}
          className={`ex-btn ${tab === "admit" ? "ex-btn-primary" : "ex-btn-secondary"}`}
        >
          Registrations &amp; Admit Cards
        </button>
      </div>

      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <InlineBanner tone="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      {tab === "venues" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <ExamCard className="p-5">
            <h2 className="text-base font-bold text-[#0f1e3c]">Add or Update Exam Venue</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Define hall code, seating capacity, and accessible seats.
            </p>
            <form onSubmit={handleUpsertVenue} className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Venue Code
                <input
                  type="text"
                  required
                  placeholder="e.g. HALL-A1"
                  value={venueCode}
                  onChange={(e) => setVenueCode(e.target.value)}
                  className="ex-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Venue Name
                <input
                  type="text"
                  required
                  placeholder="e.g. Main Auditorium Block A"
                  value={venueName}
                  onChange={(e) => setVenueName(e.target.value)}
                  className="ex-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Capacity
                <input
                  type="number"
                  min={1}
                  max={2000}
                  value={venueCapacity}
                  onChange={(e) => setVenueCapacity(Number(e.target.value) || 30)}
                  className="ex-input"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Accessible Seats
                <input
                  type="number"
                  min={0}
                  max={venueCapacity}
                  value={venueAccessible}
                  onChange={(e) => setVenueAccessible(Number(e.target.value) || 0)}
                  className="ex-input"
                />
              </label>
              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={busy || !directory.canManage}
                  className="ex-btn ex-btn-primary"
                >
                  {busy ? "Saving…" : "Save Exam Venue"}
                </button>
              </div>
            </form>
          </ExamCard>

          <ExamCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Configured Exam Venues</h2>
            {directory.venues.length === 0 ? (
              <EmptyState
                title="No exam venues configured"
                description="Add exam halls or classrooms to enable seating plans and invigilator assignments."
              />
            ) : (
              <ul className="divide-y divide-slate-100">
                {directory.venues.map((v) => (
                  <li key={v.id} className="flex items-center justify-between py-2.5 text-sm">
                    <div>
                      <span className="font-mono text-xs font-bold text-[#9c7216]">{v.code}</span>{" "}
                      <span className="font-semibold text-[#0f1e3c]">{v.name}</span>
                      <div className="text-xs text-slate-500">
                        Capacity: {v.capacity} · Accessible: {v.accessible_seats}
                      </div>
                    </div>
                    <StatusBadge tone={v.is_active ? "emerald" : "slate"}>
                      {v.is_active ? "Active" : "Inactive"}
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </ExamCard>
        </div>
      ) : null}

      {tab === "seating" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <ExamCard className="p-5 lg:col-span-2">
            <h2 className="text-base font-bold text-[#0f1e3c]">Schedule an Exam Session</h2>
            <p className="mt-1 text-xs text-slate-600">
              A session is one sitting of a subject exam: the date, time and batch that halls, seating and invigilators are assigned to.
            </p>
            <form onSubmit={handleCreateSession} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label htmlFor="new-sess-sched" className="flex flex-col gap-1 text-xs font-semibold text-slate-700 lg:col-span-3">
                Subject exam
                <select id="new-sess-sched" value={newSchedId} onChange={(e) => setNewSchedId(e.target.value)} className="ex-select">
                  <option value="">{schedOptions.length === 0 ? "No subject exams yet" : "Choose a subject exam"}</option>
                  {schedOptions.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              </label>
              <label htmlFor="new-sess-start" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Starts
                <input id="new-sess-start" type="datetime-local" required value={newStart} onChange={(e) => setNewStart(e.target.value)} className="ex-input" />
              </label>
              <label htmlFor="new-sess-end" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Ends
                <input id="new-sess-end" type="datetime-local" required value={newEnd} onChange={(e) => setNewEnd(e.target.value)} className="ex-input" />
              </label>
              <label htmlFor="new-sess-batch" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Batch name
                <input id="new-sess-batch" type="text" maxLength={40} value={newBatch} onChange={(e) => setNewBatch(e.target.value)} className="ex-input" />
              </label>
              <label htmlFor="new-sess-type" className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Type
                <select id="new-sess-type" value={newType} onChange={(e) => setNewType(e.target.value as typeof newType)} className="ex-select">
                  <option value="written">Written</option>
                  <option value="practical">Practical</option>
                  <option value="oral">Oral</option>
                  <option value="online">Online</option>
                </select>
              </label>
              <div className="flex items-end">
                <button type="submit" disabled={busy} className="ex-btn ex-btn-primary">Create Exam Session</button>
              </div>
            </form>
          </ExamCard>
          <ExamCard className="p-5">
            <h2 className="text-base font-bold text-[#0f1e3c]">
              Room Allocation &amp; Deterministic Seating Plan
            </h2>
            <div className="mt-4 flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Exam Session
                <select
                  value={selectedSessionId}
                  onChange={(e) => setSelectedSessionId(e.target.value)}
                  className="ex-select"
                >
                  {allSessions.length === 0 ? (
                    <option value="">No exam sessions created</option>
                  ) : (
                    allSessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.starts_at.slice(0, 16).replace("T", " ")} · {s.batch_label} ({s.session_type})
                      </option>
                    ))
                  )}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Venue to Allocate
                <select
                  value={selectedVenueId}
                  onChange={(e) => setSelectedVenueId(e.target.value)}
                  className="ex-select"
                >
                  {directory.venues.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.code} — {v.name} ({v.capacity} seats)
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Seating Strategy
                <select
                  value={seatingStrategy}
                  onChange={(e) =>
                    setSeatingStrategy(e.target.value as "sequential" | "alternate_section")
                  }
                  className="ex-select"
                >
                  <option value="alternate_section">Alternate Sections (Anti-Copying)</option>
                  <option value="sequential">Sequential Roll Order</option>
                </select>
              </label>

              <p className="text-xs text-slate-500">
                Order: add the registered candidates to the session, allocate a room, then generate the seating plan. Candidates must be registered for this subject, eligible and confirmed (Admit Cards tab).
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy || !selectedSessionId}
                  onClick={() => void handleAllocateCandidates()}
                  className="ex-btn ex-btn-secondary"
                >
                  Add Registered Candidates
                </button>
                <button
                  type="button"
                  disabled={busy || !selectedSessionId || !selectedVenueId}
                  onClick={() => void handleAssignRoom()}
                  className="ex-btn ex-btn-secondary"
                >
                  Allocate Room
                </button>
                <button
                  type="button"
                  disabled={busy || !selectedSessionId}
                  onClick={() => void handleGenerateSeating()}
                  className="ex-btn ex-btn-primary"
                >
                  Generate Seating Plan
                </button>
                {lastPlanId ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handlePublishSeating()}
                    className="ex-btn ex-btn-gold"
                  >
                    Publish Plan
                  </button>
                ) : null}
              </div>
            </div>
          </ExamCard>

          <ExamCard className="p-5">
            <h2 className="text-base font-bold text-[#0f1e3c]">Invigilator Duty Assignment</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Assign Chief, Invigilator, or Relief staff to an exam hall.
            </p>
            <form onSubmit={handleAssignInvigilator} className="mt-4 flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Staff Member
                <select
                  value={selectedStaffId}
                  onChange={(e) => setSelectedStaffId(e.target.value)}
                  className="ex-select"
                >
                  {directory.staff.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.full_name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Duty Role
                <select
                  value={invigilatorRole}
                  onChange={(e) =>
                    setInvigilatorRole(e.target.value as "chief" | "invigilator" | "relief")
                  }
                  className="ex-select"
                >
                  <option value="invigilator">Invigilator</option>
                  <option value="chief">Chief Invigilator</option>
                  <option value="relief">Relief Invigilator</option>
                </select>
              </label>

              <button
                type="submit"
                disabled={busy || !selectedSessionId || !selectedVenueId || !selectedStaffId}
                className="ex-btn ex-btn-primary"
              >
                Assign Invigilator Duty
              </button>
            </form>
          </ExamCard>
        </div>
      ) : null}

      {tab === "admit" ? (
        <ExamCard className="p-5">
          <h2 className="text-base font-bold text-[#0f1e3c]">
            Candidate Registration, Eligibility &amp; Admit Cards
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Populate enrolled students for an exam term, run configured attendance/fee eligibility
            checks, and batch-generate versioned admit cards.
          </p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
              Examination Term
              <select
                value={effectiveTermId}
                onChange={(e) => setSelectedTermId(e.target.value)}
                className="ex-select min-w-[240px]"
              >
                {terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.term_code})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              disabled={busy || !effectiveTermId}
              onClick={() => void handleTermAction("populate")}
              className="ex-btn ex-btn-secondary"
            >
              1. Populate Candidates
            </button>
            <button
              type="button"
              disabled={busy || !effectiveTermId}
              onClick={() => void handleTermAction("evaluate")}
              className="ex-btn ex-btn-primary"
            >
              2. Evaluate Eligibility
            </button>
            <button
              type="button"
              disabled={busy || !effectiveTermId}
              onClick={() => void handleTermAction("confirm")}
              className="ex-btn ex-btn-primary"
            >
              3. Confirm Eligible Candidates
            </button>
            <button
              type="button"
              disabled={busy || !effectiveTermId}
              onClick={() => void handleTermAction("admit")}
              className="ex-btn ex-btn-gold"
            >
              4. Generate Admit Cards
            </button>
          </div>
          {regs.length > 0 ? (
            <div className="mt-4 overflow-x-auto">
              <table className="ex-table">
                <thead>
                  <tr>
                    <th>Roll no.</th>
                    <th>Student</th>
                    <th>Subjects</th>
                    <th>Registration</th>
                    <th>Eligibility</th>
                  </tr>
                </thead>
                <tbody>
                  {regs.map((r) => (
                    <tr key={r.id}>
                      <td className="text-xs">{r.roll_number ?? "-"}</td>
                      <td className="text-xs font-medium text-slate-800">{r.student_name ?? `Student ${r.student_id.slice(0, 8)}`}</td>
                      <td className="text-xs">
                        <span className="mr-2">{r.subjects.length}</span>
                        {r.status === "registered" || r.status === "confirmed" ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openSubjects(r)}
                            aria-label={`Change subjects for ${r.student_name ?? r.student_id}`}
                            className="ex-btn ex-btn-secondary !px-2 !py-1 text-xs"
                          >
                            Change subjects
                          </button>
                        ) : null}
                      </td>
                      <td className="text-xs capitalize">{r.status}</td>
                      <td className="text-xs capitalize">{r.eligibility_status === "unevaluated" ? "not checked yet" : r.eligibility_status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          {editReg ? (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4" role="group" aria-label="Subject registration">
              <h3 className="text-sm font-bold text-[#0f1e3c]">Subjects for {editReg.student_name ?? "this student"}</h3>
              <p className="mt-1 text-xs text-slate-600">
                Compulsory subjects stay ticked. {editReg.status === "confirmed" ? "This registration is confirmed, so subjects can be removed but not added." : "Tick the optional subjects this student sits."}
              </p>
              {editOptions.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">This examination has no subject exams for the student&apos;s class yet.</p>
              ) : (
                <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                  {editOptions.map((sch) => {
                    const mandatory = editReg.subjects.some((x) => x.exam_schedule_id === sch.id && x.is_mandatory);
                    const was = editReg.subjects.some((x) => x.exam_schedule_id === sch.id);
                    const lockedAdd = editReg.status === "confirmed" && !was;
                    return (
                      <li key={sch.id}>
                        <label className="flex items-center gap-2 text-xs text-slate-800">
                          <input
                            type="checkbox"
                            checked={mandatory || editSel.has(sch.id)}
                            disabled={mandatory || lockedAdd || busy}
                            onChange={(e) => setEditSel((prev) => { const n = new Set(prev); if (e.target.checked) n.add(sch.id); else n.delete(sch.id); return n; })}
                          />
                          {subjectName(sch)}{sch.exam_date ? ` · ${sch.exam_date}` : ""}{mandatory ? " (compulsory)" : ""}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )}
              <label htmlFor="subj-reason" className="mt-3 flex flex-col gap-1 text-xs font-semibold text-slate-700">
                Reason for the change
                <input id="subj-reason" className="ex-input" maxLength={500} value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder="For example: opted for Hindi instead of French" />
              </label>
              <div className="mt-3 flex gap-2">
                <button type="button" disabled={busy || editOptions.length === 0} onClick={() => void handleSaveSubjects()} className="ex-btn ex-btn-primary">Save subjects</button>
                <button type="button" disabled={busy} onClick={() => setEditRegId(null)} className="ex-btn ex-btn-secondary">Cancel</button>
              </div>
            </div>
          ) : null}
          <p className="mt-3 text-xs text-slate-500">
            Step 1 registers every enrolled student for their class&apos;s compulsory subjects. Use Change subjects for optional subjects or a withdrawal; the reason is recorded and eligibility is checked again.
          </p>
        </ExamCard>
      ) : null}
    </div>
  );
}
