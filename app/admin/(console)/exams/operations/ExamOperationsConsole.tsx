"use client";

import { useEffect, useState } from "react";
import type { ExamDirectory } from "../_lib/directory";
import { examsApi, type ExamTerm } from "../_lib/api";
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

  async function handleTermAction(action: "populate" | "evaluate" | "admit") {
    if (!effectiveTermId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (action === "populate") {
        await examsApi.populateRegistrations(effectiveTermId);
        setNotice("Candidate registrations populated for all active enrolled sections.");
      } else if (action === "evaluate") {
        await examsApi.evaluateTermRegistrations(effectiveTermId);
        setNotice("Eligibility rules evaluated across all term candidates.");
      } else {
        await examsApi.generateAdmitCards(effectiveTermId);
        setNotice("Admit card versions generated for eligible candidates.");
      }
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
                  {directory.examSessions.length === 0 ? (
                    <option value="">No exam sessions created</option>
                  ) : (
                    directory.examSessions.map((s) => (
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

              <div className="flex flex-wrap gap-2 pt-1">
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
              onClick={() => void handleTermAction("admit")}
              className="ex-btn ex-btn-gold"
            >
              3. Generate Admit Cards
            </button>
          </div>
        </ExamCard>
      ) : null}
    </div>
  );
}
