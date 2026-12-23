"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarCheck, ClipboardCheck, FileBadge2, Play, Plus, RefreshCw } from "lucide-react";
import {
  FACILITY_CATEGORIES,
  facilitiesApi,
  generateIdempotencyKey,
  isUuid,
  type ComplianceRecord,
  type FacilityCategory,
  type FacilityChecklist,
  type FacilityInspection,
  type FacilityLocation,
  type FacilitySchedule,
} from "../_lib/api";
import {
  FacBadge,
  FacBanner,
  FacEmptyState,
  FacErrorNotice,
  formatFacDate,
  statusTone,
} from "../_components/FacilitiesUI";

type PreventiveTab = "schedules" | "checklists" | "inspections" | "compliance";

export default function PreventiveConsole() {
  const [tab, setTab] = useState<PreventiveTab>("schedules");
  const [schedules, setSchedules] = useState<FacilitySchedule[]>([]);
  const [checklists, setChecklists] = useState<FacilityChecklist[]>([]);
  const [inspections, setInspections] = useState<FacilityInspection[]>([]);
  const [selectedInsp, setSelectedInsp] = useState<FacilityInspection | null>(null);
  const [compliance, setCompliance] = useState<ComplianceRecord[]>([]);
  const [locations, setLocations] = useState<FacilityLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Schedule form
  const [schTitle, setSchTitle] = useState("");
  const [schKind, setSchKind] = useState<"preventive" | "inspection">("preventive");
  const [schCat, setSchCat] = useState<FacilityCategory>("hvac");
  const [schInterval, setSchInterval] = useState("30");
  const [schNextDue, setSchNextDue] = useState("");
  const [schLocationId, setSchLocationId] = useState("");
  const [schChecklistId, setSchChecklistId] = useState("");

  // Checklist form
  const [chkName, setChkName] = useState("");
  const [chkKind, setChkKind] = useState<FacilityChecklist["kind"]>("safety");
  const [chkItemsText, setChkItemsText] = useState("Fire extinguisher pressure in green zone*\nEmergency exit unobstructed*");

  // Schedule inspection form
  const [insKind, setInsKind] = useState("fire_safety");
  const [insDueOn, setInsDueOn] = useState("");
  const [insLocationId, setInsLocationId] = useState("");
  const [insChecklistId, setInsChecklistId] = useState("");

  // Complete inspection state
  const [inspResults, setInspResults] = useState<Array<{ result: "pass" | "fail" | "na"; note: string }>>([]);
  const [inspNotes, setInspNotes] = useState("");

  // Compliance form
  const [compKind, setCompKind] = useState("fire_noc");
  const [compTitle, setCompTitle] = useState("");
  const [compAuthority, setCompAuthority] = useState("");
  const [compIssuedOn, setCompIssuedOn] = useState("");
  const [compExpiresOn, setCompExpiresOn] = useState("");
  const [compDocRef, setCompDocRef] = useState("");

  const loadTab = useCallback(async (target: PreventiveTab) => {
    setLoading(true);
    setError(null);
    try {
      if (target === "schedules") {
        const res = await facilitiesApi.schedules.list();
        setSchedules(res.items ?? []);
      } else if (target === "checklists") {
        const res = await facilitiesApi.checklists.list();
        setChecklists(res.items ?? []);
      } else if (target === "inspections") {
        const res = await facilitiesApi.inspections.list({ limit: 100 });
        setInspections(res.items ?? []);
      } else {
        const res = await facilitiesApi.compliance.list();
        setCompliance(res.items ?? []);
      }
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const [schRes, chkRes, insRes, compRes, locRes] = await Promise.all([
          facilitiesApi.schedules.list().catch(() => ({ items: [] as FacilitySchedule[] })),
          facilitiesApi.checklists.list().catch(() => ({ items: [] as FacilityChecklist[] })),
          facilitiesApi.inspections.list({ limit: 100 }).catch(() => ({ items: [] as FacilityInspection[] })),
          facilitiesApi.compliance.list().catch(() => ({ items: [] as ComplianceRecord[] })),
          facilitiesApi.locations.list({ limit: 100 }).catch(() => ({ items: [] as FacilityLocation[] })),
        ]);
        if (!active) return;
        setSchedules(schRes.items ?? []);
        setChecklists(chkRes.items ?? []);
        setInspections(insRes.items ?? []);
        setCompliance(compRes.items ?? []);
        setLocations(locRes.items ?? []);
      } catch (err) {
        if (active) setError(err);
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, []);

  const inspectInspection = async (id: string) => {
    setError(null);
    try {
      const detail = await facilitiesApi.inspections.get(id);
      setSelectedInsp(detail);
      const count = detail.checklist_items?.length ?? 0;
      setInspResults(
        Array.from({ length: Math.max(count, 1) }, (_, idx) => ({
          result: detail.results?.[idx]?.result ?? "pass",
          note: detail.results?.[idx]?.note ?? "",
        })),
      );
      setInspNotes(detail.notes ?? "");
    } catch (err) {
      setError(err);
    }
  };

  const handleRunDueSchedules = async () => {
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await facilitiesApi.schedules.run();
      setNotice(`Schedule generator completed: ${JSON.stringify(res)}`);
      await loadTab("schedules");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        kind: schKind,
        title: schTitle.trim(),
        category: schCat,
        interval_days: Number(schInterval) || 30,
        next_due_on: schNextDue,
      };
      if (schLocationId.trim() && isUuid(schLocationId)) body.location_id = schLocationId.trim();
      if (schChecklistId.trim() && isUuid(schChecklistId)) body.checklist_id = schChecklistId.trim();

      await facilitiesApi.schedules.create(body);
      setNotice(`Schedule "${schTitle.trim()}" created.`);
      setSchTitle("");
      await loadTab("schedules");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleSchedule = async (sch: FacilitySchedule) => {
    setSubmitting(true);
    setError(null);
    try {
      await facilitiesApi.schedules.update(sch.id, { active: !sch.active });
      await loadTab("schedules");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateChecklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const items = chkItemsText
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const critical = line.endsWith("*");
          return { label: critical ? line.slice(0, -1).trim() : line, critical };
        });
      await facilitiesApi.checklists.create({
        name: chkName.trim(),
        kind: chkKind,
        items,
      });
      setNotice(`Checklist "${chkName.trim()}" created with ${items.length} items.`);
      setChkName("");
      await loadTab("checklists");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleChecklist = async (chk: FacilityChecklist) => {
    setSubmitting(true);
    setError(null);
    try {
      await facilitiesApi.checklists.update(chk.id, { active: !chk.active });
      await loadTab("checklists");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleScheduleInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        idempotency_key: generateIdempotencyKey("insp"),
        kind: insKind.trim(),
        due_on: insDueOn,
      };
      if (insLocationId.trim() && isUuid(insLocationId)) body.location_id = insLocationId.trim();
      if (insChecklistId.trim() && isUuid(insChecklistId)) body.checklist_id = insChecklistId.trim();

      const created = await facilitiesApi.inspections.schedule(body);
      setNotice("Inspection scheduled.");
      await loadTab("inspections");
      await inspectInspection(created.id);
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartInspection = async () => {
    if (!selectedInsp) return;
    setSubmitting(true);
    setError(null);
    try {
      await facilitiesApi.inspections.start(selectedInsp.id);
      setNotice("Inspection started.");
      await inspectInspection(selectedInsp.id);
      await loadTab("inspections");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInsp) return;
    const missingFailNote = inspResults.some((r) => r.result === "fail" && !r.note.trim());
    if (missingFailNote) {
      setError(new Error("Every failed checklist item requires a defect note before completing the inspection."));
      return;
    }
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const completed = await facilitiesApi.inspections.complete(selectedInsp.id, {
        results: inspResults.map((r) => ({
          result: r.result,
          ...(r.note.trim() ? { note: r.note.trim() } : {}),
        })),
        notes: inspNotes.trim() || undefined,
      });
      setNotice(
        completed.follow_up_wo_id
          ? `Inspection completed (${completed.outcome ?? "recorded"}) and follow-up work order auto-created.`
          : `Inspection completed (${completed.outcome ?? "recorded"}).`,
      );
      await inspectInspection(selectedInsp.id);
      await loadTab("inspections");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const body: Record<string, unknown> = {
        kind: compKind.trim(),
        title: compTitle.trim(),
        expires_on: compExpiresOn,
      };
      if (compAuthority.trim()) body.authority = compAuthority.trim();
      if (compIssuedOn.trim()) body.issued_on = compIssuedOn.trim();
      if (compDocRef.trim()) body.document_ref = compDocRef.trim();

      await facilitiesApi.compliance.create(body);
      setNotice(`Compliance certificate "${compTitle.trim()}" recorded.`);
      setCompTitle("");
      setCompAuthority("");
      setCompDocRef("");
      await loadTab("compliance");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleCompliance = async (rec: ComplianceRecord) => {
    setSubmitting(true);
    setError(null);
    try {
      await facilitiesApi.compliance.update(rec.id, { status: rec.status === "active" ? "revoked" : "active" });
      await loadTab("compliance");
    } catch (err) {
      setError(err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <section className="fac-hero">
        <div className="fac-hero-top">
          <div>
            <span className="fac-eyebrow">
              <CalendarCheck size={13} aria-hidden />
              Preventive Care &amp; Statutory Safety
            </span>
            <h1 className="fac-hero-title fac-display">Preventive Maintenance, Inspections &amp; Compliance</h1>
            <p className="fac-hero-subtitle">
              Automate recurring maintenance schedules, execute structured pass/fail/N/A inspection checklists with
              automatic follow-up work orders, and track Fire NOC and statutory safety certificates.
            </p>
          </div>
          <div className="fac-hero-actions">
            <button type="button" className="fac-btn fac-btn-gold" disabled={submitting} onClick={() => void handleRunDueSchedules()}>
              <Play size={15} aria-hidden />
              Run Due Schedules
            </button>
          </div>
        </div>
      </section>

      <div className="fac-tabs" role="tablist" aria-label="Preventive maintenance sections">
        <button type="button" className="fac-tab" data-active={tab === "schedules"} onClick={() => setTab("schedules")}>
          <CalendarCheck size={15} aria-hidden />
          Schedules ({schedules.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "checklists"} onClick={() => setTab("checklists")}>
          <ClipboardCheck size={15} aria-hidden />
          Checklists ({checklists.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "inspections"} onClick={() => setTab("inspections")}>
          <ClipboardCheck size={15} aria-hidden />
          Inspections ({inspections.length})
        </button>
        <button type="button" className="fac-tab" data-active={tab === "compliance"} onClick={() => setTab("compliance")}>
          <FileBadge2 size={15} aria-hidden />
          Compliance ({compliance.length})
        </button>
      </div>

      {notice ? <FacBanner tone="success">{notice}</FacBanner> : null}
      <FacErrorNotice error={error} onRetry={() => void loadTab(tab)} />

      {tab === "schedules" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Recurring Schedules</h2>
                <p className="fac-card-desc">Preventive work-order and inspection cadences.</p>
              </div>
              <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void loadTab("schedules")}>
                <RefreshCw size={14} aria-hidden />
              </button>
            </div>
            {loading ? (
              <div className="fac-skeleton" style={{ height: 160 }} />
            ) : schedules.length === 0 ? (
              <FacEmptyState title="No preventive schedules yet" description="Create a recurring HVAC, electrical, or safety schedule." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Schedule</th>
                      <th>Interval</th>
                      <th>Next Due</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedules.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{s.title}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>
                            {s.kind} {s.category ? `· ${s.category}` : ""}
                          </div>
                        </td>
                        <td className="fac-tabular">Every {s.interval_days}d</td>
                        <td className="fac-tabular">{formatFacDate(s.next_due_on)}</td>
                        <td>
                          <FacBadge tone={s.active ? "teal" : "neutral"}>{s.active ? "active" : "paused"}</FacBadge>
                        </td>
                        <td>
                          <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void handleToggleSchedule(s)}>
                            {s.active ? "Pause" : "Resume"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">
                  <Plus size={16} aria-hidden />
                  New Recurring Schedule
                </h2>
              </div>
            </div>
            <form onSubmit={(e) => void handleCreateSchedule(e)} className="fac-form-grid">
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="sch-title">
                  Title *
                </label>
                <input id="sch-title" className="fac-input" required placeholder="Quarterly DG Set Servicing" value={schTitle} onChange={(e) => setSchTitle(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="sch-kind">
                  Schedule Kind
                </label>
                <select id="sch-kind" className="fac-select" value={schKind} onChange={(e) => setSchKind(e.target.value as "preventive" | "inspection")}>
                  <option value="preventive">Preventive WO</option>
                  <option value="inspection">Inspection</option>
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="sch-cat">
                  Category
                </label>
                <select id="sch-cat" className="fac-select" value={schCat} onChange={(e) => setSchCat(e.target.value as FacilityCategory)}>
                  {FACILITY_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="sch-int">
                  Interval (Days) *
                </label>
                <input id="sch-int" type="number" min={1} className="fac-input" required value={schInterval} onChange={(e) => setSchInterval(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="sch-due">
                  Next Due Date *
                </label>
                <input id="sch-due" type="date" className="fac-input" required value={schNextDue} onChange={(e) => setSchNextDue(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="sch-loc">
                  Location
                </label>
                <select id="sch-loc" className="fac-select" value={schLocationId} onChange={(e) => setSchLocationId(e.target.value)}>
                  <option value="">Optional location</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.code} — {l.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="sch-chk">
                  Checklist
                </label>
                <select id="sch-chk" className="fac-select" value={schChecklistId} onChange={(e) => setSchChecklistId(e.target.value)}>
                  <option value="">Optional checklist</option>
                  {checklists.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Save Schedule
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {tab === "checklists" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Inspection Checklists</h2>
                <p className="fac-card-desc">Reusable safety and preventive inspection templates.</p>
              </div>
            </div>
            {checklists.length === 0 ? (
              <FacEmptyState title="No checklists defined" description="Create a checklist template with one check item per line." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Checklist</th>
                      <th>Items</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {checklists.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{c.name}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>{c.kind}</div>
                        </td>
                        <td className="fac-tabular">{c.items?.length ?? 0}</td>
                        <td>
                          <FacBadge tone={c.active ? "teal" : "neutral"}>{c.active ? "active" : "inactive"}</FacBadge>
                        </td>
                        <td>
                          <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void handleToggleChecklist(c)}>
                            {c.active ? "Disable" : "Enable"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Create Checklist Template</h2>
                <p className="fac-card-desc">End a line with * to mark an item as safety-critical.</p>
              </div>
            </div>
            <form onSubmit={(e) => void handleCreateChecklist(e)} className="fac-form-grid">
              <div className="fac-field">
                <label className="fac-label" htmlFor="chk-name">
                  Checklist Name *
                </label>
                <input id="chk-name" className="fac-input" required placeholder="Monthly Fire Safety Audit" value={chkName} onChange={(e) => setChkName(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="chk-kind">
                  Kind
                </label>
                <select id="chk-kind" className="fac-select" value={chkKind} onChange={(e) => setChkKind(e.target.value as FacilityChecklist["kind"])}>
                  <option value="safety">Safety</option>
                  <option value="preventive">Preventive</option>
                  <option value="inspection">Inspection</option>
                </select>
              </div>
              <div className="fac-field fac-field-full">
                <label className="fac-label" htmlFor="chk-items">
                  Checklist Items (one per line) *
                </label>
                <textarea id="chk-items" className="fac-textarea" rows={5} required value={chkItemsText} onChange={(e) => setChkItemsText(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Save Checklist
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}

      {tab === "inspections" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Inspection Register</h2>
                <p className="fac-card-desc">Select an inspection to start or submit pass/fail/N/A item results.</p>
              </div>
            </div>
            {inspections.length === 0 ? (
              <FacEmptyState title="No inspections scheduled" description="Schedule an ad-hoc or checklist-driven safety inspection." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Inspection</th>
                      <th>Due On</th>
                      <th>Status</th>
                      <th>Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inspections.map((ins) => (
                      <tr
                        key={ins.id}
                        style={{ cursor: "pointer", background: selectedInsp?.id === ins.id ? "rgba(210,166,74,0.08)" : undefined }}
                        onClick={() => void inspectInspection(ins.id)}
                      >
                        <td style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{ins.inspection_no || ins.kind}</td>
                        <td className="fac-tabular">{formatFacDate(ins.due_on)}</td>
                        <td>
                          <FacBadge tone={statusTone(ins.status)}>{ins.status.replace(/_/g, " ")}</FacBadge>
                        </td>
                        <td>{ins.outcome ? <FacBadge tone={statusTone(ins.outcome)}>{ins.outcome}</FacBadge> : "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.2rem" }}>
            {selectedInsp ? (
              <section className="fac-card">
                <div className="fac-card-header">
                  <div>
                    <h2 className="fac-card-title fac-display">{selectedInsp.inspection_no || selectedInsp.kind}</h2>
                    <p className="fac-card-desc">
                      Due {formatFacDate(selectedInsp.due_on)} · Status: {selectedInsp.status.replace(/_/g, " ")}
                    </p>
                  </div>
                  {selectedInsp.status === "scheduled" ? (
                    <button type="button" className="fac-btn fac-btn-primary fac-btn-sm" disabled={submitting} onClick={() => void handleStartInspection()}>
                      Start Inspection
                    </button>
                  ) : null}
                </div>

                {selectedInsp.follow_up_wo_id ? (
                  <FacBanner tone="warn" title="Follow-up work order linked">
                    Failed inspection items automatically generated a corrective work order.
                  </FacBanner>
                ) : null}

                {selectedInsp.status === "in_progress" ? (
                  <form onSubmit={(e) => void handleCompleteInspection(e)} style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
                    {inspResults.map((row, idx) => {
                      const itemLabel = selectedInsp.checklist_items?.[idx]?.label ?? `Check item ${idx + 1}`;
                      return (
                        <div key={idx} style={{ padding: "0.7rem", borderRadius: "0.75rem", border: "1px solid var(--fac-border)", display: "flex", flexDirection: "column", gap: "0.45rem" }}>
                          <div style={{ fontSize: "0.84rem", fontWeight: 600, color: "var(--fac-navy)" }}>{itemLabel}</div>
                          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
                            <select
                              className="fac-select"
                              style={{ width: "120px" }}
                              value={row.result}
                              onChange={(e) => {
                                const val = e.target.value as "pass" | "fail" | "na";
                                setInspResults((prev) => prev.map((r, i) => (i === idx ? { ...r, result: val } : r)));
                              }}
                            >
                              <option value="pass">Pass</option>
                              <option value="fail">Fail</option>
                              <option value="na">N/A</option>
                            </select>
                            <input
                              className="fac-input"
                              style={{ flex: "1 1 180px" }}
                              placeholder={row.result === "fail" ? "Mandatory defect note *" : "Observation (optional)"}
                              required={row.result === "fail"}
                              value={row.note}
                              onChange={(e) => {
                                const val = e.target.value;
                                setInspResults((prev) => prev.map((r, i) => (i === idx ? { ...r, note: val } : r)));
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                    <textarea
                      className="fac-textarea"
                      placeholder="Overall inspection summary notes…"
                      value={inspNotes}
                      onChange={(e) => setInspNotes(e.target.value)}
                    />
                    <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                      Complete Inspection
                    </button>
                  </form>
                ) : null}
              </section>
            ) : null}

            <section className="fac-card">
              <div className="fac-card-header">
                <div>
                  <h2 className="fac-card-title fac-display">Schedule Inspection</h2>
                </div>
              </div>
              <form onSubmit={(e) => void handleScheduleInspection(e)} className="fac-form-grid">
                <div className="fac-field">
                  <label className="fac-label" htmlFor="ins-kind">
                    Inspection Type *
                  </label>
                  <input id="ins-kind" className="fac-input" required value={insKind} onChange={(e) => setInsKind(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="ins-due">
                    Due Date *
                  </label>
                  <input id="ins-due" type="date" className="fac-input" required value={insDueOn} onChange={(e) => setInsDueOn(e.target.value)} />
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="ins-loc">
                    Location
                  </label>
                  <select id="ins-loc" className="fac-select" value={insLocationId} onChange={(e) => setInsLocationId(e.target.value)}>
                    <option value="">Optional location</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.code} — {l.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fac-field">
                  <label className="fac-label" htmlFor="ins-chk">
                    Checklist Template
                  </label>
                  <select id="ins-chk" className="fac-select" value={insChecklistId} onChange={(e) => setInsChecklistId(e.target.value)}>
                    <option value="">Optional checklist</option>
                    {checklists.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="fac-field fac-field-full">
                  <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                    Schedule Inspection
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      ) : null}

      {tab === "compliance" ? (
        <div className="fac-grid-2">
          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Statutory Compliance Register</h2>
                <p className="fac-card-desc">Fire NOC, electrical safety, elevator fitness, and building certificates.</p>
              </div>
            </div>
            {compliance.length === 0 ? (
              <FacEmptyState title="No compliance certificates recorded" description="Add campus safety certificates to track renewal alerts." />
            ) : (
              <div className="fac-table-wrap">
                <table className="fac-table">
                  <thead>
                    <tr>
                      <th>Certificate</th>
                      <th>Authority</th>
                      <th>Expires On</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compliance.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <div style={{ fontWeight: 700, color: "var(--fac-navy)" }}>{c.title}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--fac-muted)" }}>{c.kind}</div>
                        </td>
                        <td>{c.authority || "—"}</td>
                        <td className="fac-tabular">
                          {formatFacDate(c.expires_on)}
                          {c.days_left !== undefined ? (
                            <div style={{ fontSize: "0.73rem", color: c.days_left <= 30 ? "var(--fac-coral)" : "var(--fac-muted)" }}>
                              {c.days_left}d left
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <FacBadge tone={statusTone(c.status)}>{c.status}</FacBadge>
                        </td>
                        <td>
                          <button type="button" className="fac-btn fac-btn-secondary fac-btn-sm" onClick={() => void handleToggleCompliance(c)}>
                            {c.status === "active" ? "Revoke" : "Restore"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="fac-card">
            <div className="fac-card-header">
              <div>
                <h2 className="fac-card-title fac-display">Add Compliance Record</h2>
              </div>
            </div>
            <form onSubmit={(e) => void handleCreateCompliance(e)} className="fac-form-grid">
              <div className="fac-field">
                <label className="fac-label" htmlFor="comp-kind">
                  Certificate Kind *
                </label>
                <input id="comp-kind" className="fac-input" required placeholder="fire_noc / lift_fitness" value={compKind} onChange={(e) => setCompKind(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="comp-title">
                  Title *
                </label>
                <input id="comp-title" className="fac-input" required placeholder="Annual Fire Safety NOC 2026" value={compTitle} onChange={(e) => setCompTitle(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="comp-auth">
                  Issuing Authority
                </label>
                <input id="comp-auth" className="fac-input" placeholder="State Fire & Emergency Services" value={compAuthority} onChange={(e) => setCompAuthority(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="comp-issued">
                  Issued On
                </label>
                <input id="comp-issued" type="date" className="fac-input" value={compIssuedOn} onChange={(e) => setCompIssuedOn(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="comp-exp">
                  Expires On *
                </label>
                <input id="comp-exp" type="date" className="fac-input" required value={compExpiresOn} onChange={(e) => setCompExpiresOn(e.target.value)} />
              </div>
              <div className="fac-field">
                <label className="fac-label" htmlFor="comp-doc">
                  M25 Document Ref
                </label>
                <input id="comp-doc" className="fac-input" placeholder="Certificate document ref" value={compDocRef} onChange={(e) => setCompDocRef(e.target.value)} />
              </div>
              <div className="fac-field fac-field-full">
                <button type="submit" className="fac-btn fac-btn-primary" disabled={submitting}>
                  Save Compliance Certificate
                </button>
              </div>
            </form>
          </section>
        </div>
      ) : null}
    </>
  );
}
