"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import React, { useCallback, useEffect, useState } from "react";
import {
  cafeteriaApi,
  hasCapability,
  makeIdempotencyKey,
  mapCafeteriaError,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaDocument,
  type CafeteriaFacility,
  type CounterKind,
  type DocumentKind,
  type FacilityKind,
  type FacilityStatus,
  type NoticeAudience,
  type NoticeKind,
  type StaffRole,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  CapabilityNotice,
  EmptyState,
  ErrorBanner,
  FacilitySelector,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/CafeteriaUI";
import { lowerCode } from "../_lib/codes";

type SetupTab = "facility" | "counters_windows" | "closures" | "staff" | "documents" | "notices";

// Day numbers follow the database (1 = Monday ... 7 = Sunday).
const DAYS: { label: string; n: number }[] = [
  { label: "Mon", n: 1 }, { label: "Tue", n: 2 }, { label: "Wed", n: 3 }, { label: "Thu", n: 4 },
  { label: "Fri", n: 5 }, { label: "Sat", n: 6 }, { label: "Sun", n: 7 },
];

export function SetupConsole() {
  const [tab, setTab] = useState<SetupTab>("facility");
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [detail, setDetail] = useState<CafeteriaFacility | null>(null);
  const [documents, setDocuments] = useState<CafeteriaDocument[]>([]);
  const [caps, setCaps] = useState<CafeteriaCapability[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Facility form
  const [facCode, setFacCode] = useState("");
  const [facName, setFacName] = useState("");
  const [facKind, setFacKind] = useState<FacilityKind>("cafeteria");
  const [facStatus, setFacStatus] = useState<FacilityStatus>("active");
  const [maxDiscountPct, setMaxDiscountPct] = useState("5");
  const [allowCharge, setAllowCharge] = useState(true);

  // Counter form
  const [cntCode, setCntCode] = useState("");
  const [cntName, setCntName] = useState("");
  const [cntKind, setCntKind] = useState<CounterKind>("pos");

  // Window form
  const [winCode, setWinCode] = useState("");
  const [winName, setWinName] = useState("");
  const [winStart, setWinStart] = useState("08:00");
  const [winEnd, setWinEnd] = useState("10:00");
  const [winDays, setWinDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);

  // Closure form
  const [closureDate, setClosureDate] = useState(todayIstDate());
  const [closureReason, setClosureReason] = useState("");

  // Staff form
  const [staffUserId, setStaffUserId] = useState("");
  const [staffRole, setStaffRole] = useState<StaffRole>("cashier");
  const [staffValidTo, setStaffValidTo] = useState("");

  // Compliance Document form
  const [docId, setDocId] = useState("");
  const [docKind, setDocKind] = useState<DocumentKind>("food_safety");
  const [docValidUntil, setDocValidUntil] = useState("");

  // Notice form
  const [noticeKind, setNoticeKind] = useState<NoticeKind>("menu");
  const [noticeAudience, setNoticeAudience] = useState<NoticeAudience>("enrolled");
  const [noticeTitle, setNoticeTitle] = useState("");
  const [noticeBody, setNoticeBody] = useState("");
  const [noticeWithinDays, setNoticeWithinDays] = useState("7");

  const loadAll = useCallback(async (preferredId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await cafeteriaApi.listFacilities();
      const list = res.facilities ?? [];
      setFacilities(list);
      const targetId = preferredId || selectedId || list[0]?.id || "";
      if (targetId && targetId !== selectedId) {
        setSelectedId(targetId);
      }
      if (targetId) {
        const [facDetail, docRes] = await Promise.all([
          cafeteriaApi.getFacility(targetId),
          cafeteriaApi.listDocuments(targetId).catch(() => ({ documents: [] })),
        ]);
        setDetail(facDetail);
        setDocuments(docRes.documents ?? []);
        setCaps(facDetail.my_capabilities ?? res.my_capabilities ?? []);
      } else {
        setDetail(null);
        setDocuments([]);
        setCaps(res.my_capabilities ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAll(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadAll]);

  const canSetup = hasCapability(caps, "setup");

  const handleCreateFacility = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const bps = Math.max(0, Math.min(10000, Math.round(Number(maxDiscountPct || "0") * 100)));
      const saved = await cafeteriaApi.saveFacility({
        code: facCode.trim(),
        name: facName.trim(),
        kind: facKind,
        status: facStatus,
        settings: { max_cashier_discount_bps: bps, allow_student_charge: allowCharge },
      });
      setFacCode("");
      setFacName("");
      setSuccess(`Facility "${saved.name ?? facName}" saved.`);
      await loadAll(saved.id);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateCurrentSettings = async () => {
    if (!detail) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const bps = Math.max(0, Math.min(10000, Math.round(Number(maxDiscountPct || "0") * 100)));
      await cafeteriaApi.saveFacility({
        id: detail.id,
        status: facStatus,
        expected_version: detail.version,
        settings: { max_cashier_discount_bps: bps, allow_student_charge: allowCharge },
      });
      setSuccess("Facility settings updated.");
      await loadAll(detail.id);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCounter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.saveCounter(selectedId, {
        code: cntCode.trim(),
        name: cntName.trim(),
        kind: cntKind,
        status: "active",
      });
      setCntCode("");
      setCntName("");
      setSuccess("Counter saved.");
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveWindow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.saveWindow(selectedId, {
        code: lowerCode(winCode),
        name: winName.trim(),
        starts_at: winStart,
        ends_at: winEnd,
        days: winDays,
        status: "active",
      });
      setWinCode("");
      setWinName("");
      setSuccess("Service window saved.");
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddClosure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.setClosure(selectedId, { on: closureDate, reason: closureReason.trim() });
      setClosureReason("");
      setSuccess(`Closure scheduled for ${closureDate}.`);
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveClosure = async (on: string) => {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.removeClosure(selectedId, on);
      setSuccess(`Closure on ${on} removed.`);
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAssignStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.assignStaff(selectedId, {
        user_id: staffUserId.trim(),
        role: staffRole,
        valid_to: staffValidTo || null,
      });
      setStaffUserId("");
      setStaffValidTo("");
      setSuccess("Staff role assigned.");
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEndStaff = async (staffId: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.endStaff(staffId);
      setSuccess("Staff assignment ended.");
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLinkDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.linkDocument(selectedId, {
        document_id: docId.trim(),
        kind: docKind,
        valid_until: docValidUntil || null,
      });
      setDocId("");
      setDocValidUntil("");
      setSuccess("M25 compliance document linked.");
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnlinkDocument = async (documentId: string) => {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.unlinkDocument(selectedId, documentId);
      setSuccess("Compliance document unlinked.");
      await loadAll(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSendNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.sendNotice(selectedId, {
        kind: noticeKind,
        audience: noticeAudience,
        title: noticeTitle.trim(),
        body: noticeBody.trim(),
        within_days: noticeAudience === "expiring" ? Number(noticeWithinDays || "7") : undefined,
        idempotency_key: makeIdempotencyKey("notice"),
      });
      setNoticeTitle("");
      setNoticeBody("");
      setSuccess("In-app notice queued and domain event emitted.");
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const toggleDay = (d: number) => {
    setWinDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort()));
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Configuration & Compliance"
        title="Cafeteria & Mess Setup"
        subtitle="Configure facilities, POS & serving counters, service windows, closure dates, staff roles, M25 compliance documents, and M18 in-app notices."
        actions={
          <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} />
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="caf-tabbar" role="tablist">
        {(
          [
            ["facility", "Facilities & Settings"],
            ["counters_windows", "Counters & Windows"],
            ["closures", "Closures"],
            ["staff", "Staff & Duties"],
            ["documents", "Compliance Docs (M25)"],
            ["notices", "Notices (M18)"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className="caf-tab"
            data-active={tab === id ? "true" : "false"}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <Panel title="Loading facility configuration">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          {!canSetup ? <CapabilityNotice required="setup" /> : null}

          {tab === "facility" ? (
            <div className="caf-grid-2">
              <Panel title="Create New Facility" subtitle="Cafeteria, hostel mess, or snack counter.">
                <form className="flex flex-col gap-3" onSubmit={handleCreateFacility}>
                  <div className="caf-form-grid">
                    <div className="caf-field">
                      <label className="caf-label">Code</label>
                      <input
                        className="caf-input"
                        placeholder="MAIN-CAF"
                        value={facCode}
                        onChange={(e) => setFacCode(e.target.value)}
                        required
                      />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Name</label>
                      <input
                        className="caf-input"
                        placeholder="Main Campus Cafeteria"
                        value={facName}
                        onChange={(e) => setFacName(e.target.value)}
                        required
                      />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Kind</label>
                      <select
                        className="caf-select"
                        value={facKind}
                        onChange={(e) => setFacKind(e.target.value as FacilityKind)}
                      >
                        <option value="cafeteria">Cafeteria</option>
                        <option value="mess">Mess</option>
                        <option value="snack_counter">Snack Counter</option>
                      </select>
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Max Cashier Discount (%)</label>
                      <input
                        className="caf-input caf-num"
                        type="number"
                        min="0"
                        max="100"
                        step="0.5"
                        value={maxDiscountPct}
                        onChange={(e) => setMaxDiscountPct(e.target.value)}
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-sm text-[#10243D]">
                    <input
                      type="checkbox"
                      checked={allowCharge}
                      onChange={(e) => setAllowCharge(e.target.checked)}
                    />
                    Allow student charge (receivable settled against M11 invoice)
                  </label>
                  <div>
                    <button type="submit" className="caf-btn caf-btn-primary" disabled={busy || !canSetup}>
                      Create Facility
                    </button>
                  </div>
                </form>
              </Panel>

              <Panel
                title="Selected Facility Policy"
                subtitle={detail ? `${detail.name} (${detail.code}) · v${detail.version}` : "Select a facility"}
              >
                {detail ? (
                  <div className="flex flex-col gap-3">
                    <div className="caf-form-grid">
                      <div className="caf-field">
                        <label className="caf-label">Status</label>
                        <select
                          className="caf-select"
                          value={facStatus}
                          onChange={(e) => setFacStatus(e.target.value as FacilityStatus)}
                        >
                          <option value="active">Active</option>
                          <option value="suspended">Suspended</option>
                          <option value="closed">Closed</option>
                        </select>
                      </div>
                      <div className="caf-field">
                        <label className="caf-label">Max Cashier Discount (%)</label>
                        <input
                          className="caf-input caf-num"
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={maxDiscountPct}
                          onChange={(e) => setMaxDiscountPct(e.target.value)}
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      className="caf-btn caf-btn-gold self-start"
                      onClick={() => void handleUpdateCurrentSettings()}
                      disabled={busy || !canSetup}
                    >
                      Save Policy Update (v{detail.version})
                    </button>
                  </div>
                ) : (
                  <EmptyState title="No facility selected" description="Create or select a facility above." />
                )}
              </Panel>
            </div>
          ) : null}

          {tab === "counters_windows" ? (
            <div className="caf-grid-2">
              <Panel title="Counters" subtitle="POS, kitchen, and meal-serving counters.">
                <form className="caf-form-grid mb-4" onSubmit={handleSaveCounter}>
                  <div className="caf-field">
                    <label className="caf-label">Code</label>
                    <input className="caf-input" value={cntCode} onChange={(e) => setCntCode(e.target.value)} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Name</label>
                    <input className="caf-input" value={cntName} onChange={(e) => setCntName(e.target.value)} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Kind</label>
                    <select className="caf-select" value={cntKind} onChange={(e) => setCntKind(e.target.value as CounterKind)}>
                      <option value="pos">POS</option>
                      <option value="serving">Serving</option>
                      <option value="kitchen">Kitchen</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button type="submit" className="caf-btn caf-btn-primary w-full" disabled={busy || !canSetup || !selectedId}>
                      Add Counter
                    </button>
                  </div>
                </form>

                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Name</th>
                        <th>Kind</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail?.counters ?? []).map((c) => (
                        <tr key={c.id}>
                          <td className="font-mono text-xs">{c.code}</td>
                          <td className="font-semibold">{c.name}</td>
                          <td><StatusBadge status={c.kind} /></td>
                          <td><StatusBadge status={c.status} /></td>
                        </tr>
                      ))}
                      {(detail?.counters ?? []).length === 0 ? (
                        <tr>
                          <td colSpan={4} className="text-center text-xs text-[#52647C]">No counters configured.</td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </Panel>

              <Panel title="Service Windows" subtitle="Breakfast, Lunch, Snacks, Dinner schedules (IST).">
                <form className="flex flex-col gap-3 mb-4" onSubmit={handleSaveWindow}>
                  <div className="caf-form-grid">
                    <div className="caf-field">
                      <label className="caf-label">Code</label>
                      <input className="caf-input" placeholder="lunch" value={winCode} onChange={(e) => setWinCode(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Name</label>
                      <input className="caf-input" placeholder="Lunch Service" value={winName} onChange={(e) => setWinName(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Starts (IST)</label>
                      <input className="caf-input" type="time" value={winStart} onChange={(e) => setWinStart(e.target.value)} required />
                    </div>
                    <div className="caf-field">
                      <label className="caf-label">Ends (IST)</label>
                      <input className="caf-input" type="time" value={winEnd} onChange={(e) => setWinEnd(e.target.value)} required />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {DAYS.map(({ label: lbl, n }) => (
                      <button
                        key={lbl}
                        type="button"
                        aria-pressed={winDays.includes(n)}
                        className={`caf-btn caf-btn-sm ${winDays.includes(n) ? "caf-btn-primary" : "caf-btn-secondary"}`}
                        onClick={() => toggleDay(n)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <button type="submit" className="caf-btn caf-btn-primary self-start" disabled={busy || !canSetup || !selectedId}>
                    Add Service Window
                  </button>
                </form>

                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Window</th>
                        <th>Hours (IST)</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail?.windows ?? []).map((w) => (
                        <tr key={w.id}>
                          <td className="font-mono text-xs">{w.code}</td>
                          <td className="font-semibold">{w.name}</td>
                          <td className="caf-num">{w.starts_at} – {w.ends_at}</td>
                          <td><StatusBadge status={w.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          ) : null}

          {tab === "closures" ? (
            <Panel title="Facility Closures" subtitle="Schedule holiday or maintenance closures; blocks meal issuance automatically.">
              <form className="caf-form-grid mb-4" onSubmit={handleAddClosure}>
                <div className="caf-field">
                  <label className="caf-label">Closure Date</label>
                  <input className="caf-input" type="date" value={closureDate} onChange={(e) => setClosureDate(e.target.value)} required />
                </div>
                <div className="caf-field">
                  <label className="caf-label">Reason (min 3 chars)</label>
                  <input className="caf-input" placeholder="Annual deep cleaning" value={closureReason} onChange={(e) => setClosureReason(e.target.value)} required minLength={3} />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="caf-btn caf-btn-primary" disabled={busy || !canSetup || !selectedId}>
                    Schedule Closure
                  </button>
                </div>
              </form>

              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Reason</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail?.closures ?? []).map((cl, idx) => {
                      const d = cl.closed_on ?? cl.on ?? "";
                      return (
                        <tr key={`${d}-${idx}`}>
                          <td className="caf-num font-semibold">{d}</td>
                          <td>{cl.reason}</td>
                          <td>
                            <button
                              type="button"
                              className="caf-btn caf-btn-sm caf-btn-danger"
                              disabled={busy || !canSetup}
                              onClick={() => void handleRemoveClosure(d)}
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}

          {tab === "staff" ? (
            <Panel title="Facility Staff & Duty Roles" subtitle="Assign manager, mess_manager, kitchen, cashier, inventory, or auditor duties.">
              <form className="caf-form-grid mb-4" onSubmit={handleAssignStaff}>
                <div className="caf-field">
                  <label className="caf-label">Staff member</label>
                  <PersonSelect kind="staff" idField="user" className="caf-input font-mono" value={staffUserId} placeholder="00000000-0000-0000-0000-000000000000" onChange={setStaffUserId} required />
                </div>
                <div className="caf-field">
                  <label className="caf-label">Cafeteria Role</label>
                  <select className="caf-select" value={staffRole} onChange={(e) => setStaffRole(e.target.value as StaffRole)}>
                    <option value="manager">Manager</option>
                    <option value="mess_manager">Mess Manager</option>
                    <option value="kitchen">Kitchen</option>
                    <option value="cashier">Cashier</option>
                    <option value="inventory">Inventory</option>
                    <option value="auditor">Auditor</option>
                  </select>
                </div>
                <div className="caf-field">
                  <label className="caf-label">Valid Until (optional)</label>
                  <input className="caf-input" type="date" value={staffValidTo} onChange={(e) => setStaffValidTo(e.target.value)} />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="caf-btn caf-btn-primary" disabled={busy || !canSetup || !selectedId}>
                    Assign Staff
                  </button>
                </div>
              </form>

              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>User ID</th>
                      <th>Role</th>
                      <th>Valid To</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(detail?.staff ?? []).map((st) => (
                      <tr key={st.id}>
                        <td className="font-mono text-xs">{st.user_id}</td>
                        <td><StatusBadge status={st.role} /></td>
                        <td className="caf-num">{st.valid_to ?? "Ongoing"}</td>
                        <td>
                          <button
                            type="button"
                            className="caf-btn caf-btn-sm caf-btn-danger"
                            disabled={busy || !canSetup}
                            onClick={() => void handleEndStaff(st.id)}
                          >
                            End Duty
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}

          {tab === "documents" ? (
            <Panel title="Compliance Documents (M25)" subtitle="Link FSSAI licences, food safety, inspection, and pest-control documents from M25.">
              <form className="caf-form-grid mb-4" onSubmit={handleLinkDocument}>
                <div className="caf-field">
                  <label className="caf-label">M25 Document UUID</label>
                  <input className="caf-input font-mono" value={docId} onChange={(e) => setDocId(e.target.value)} required />
                </div>
                <div className="caf-field">
                  <label className="caf-label">Compliance Category</label>
                  <select className="caf-select" value={docKind} onChange={(e) => setDocKind(e.target.value as DocumentKind)}>
                    <option value="licence">Licence</option>
                    <option value="food_safety">Food Safety (FSSAI)</option>
                    <option value="inspection">Inspection</option>
                    <option value="pest_control">Pest Control</option>
                    <option value="other">Other</option>
                  </select>
                </div>
                <div className="caf-field">
                  <label className="caf-label">Valid Until</label>
                  <input className="caf-input" type="date" value={docValidUntil} onChange={(e) => setDocValidUntil(e.target.value)} />
                </div>
                <div className="flex items-end">
                  <button type="submit" className="caf-btn caf-btn-primary" disabled={busy || !canSetup || !selectedId}>
                    Link Document
                  </button>
                </div>
              </form>

              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Document ID</th>
                      <th>Kind</th>
                      <th>Valid Until</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.map((doc) => (
                      <tr key={doc.document_id}>
                        <td className="font-mono text-xs">{doc.document_id}</td>
                        <td><StatusBadge status={doc.kind} /></td>
                        <td className="caf-num">{doc.valid_until ?? "—"}</td>
                        <td>
                          <button
                            type="button"
                            className="caf-btn caf-btn-sm caf-btn-danger"
                            disabled={busy || !canSetup}
                            onClick={() => void handleUnlinkDocument(doc.document_id)}
                          >
                            Unlink
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : null}

          {tab === "notices" ? (
            <Panel title="Facility Notices & Announcements (M18)" subtitle="Publish menu updates, plan expiry reminders, or service change alerts.">
              <div className="mb-4">
                <BoundaryDisclosure
                  title="M18 Delivery Scope"
                  text="Notices write in-app notification rows and emit cafeteria.* domain events. External delivery via email, SMS, WhatsApp, or push is not verified by this module."
                />
              </div>
              <form className="flex flex-col gap-3" onSubmit={handleSendNotice}>
                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Notice Kind</label>
                    <select className="caf-select" value={noticeKind} onChange={(e) => setNoticeKind(e.target.value as NoticeKind)}>
                      <option value="menu">Menu Update</option>
                      <option value="plan_reminder">Plan Expiry Reminder</option>
                      <option value="service_change">Service Change</option>
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Audience</label>
                    <select className="caf-select" value={noticeAudience} onChange={(e) => setNoticeAudience(e.target.value as NoticeAudience)}>
                      <option value="enrolled">Enrolled Members</option>
                      <option value="expiring">Expiring Plans</option>
                      <option value="staff">Facility Staff</option>
                    </select>
                  </div>
                  {noticeAudience === "expiring" ? (
                    <div className="caf-field">
                      <label className="caf-label">Within Days (1–60)</label>
                      <input className="caf-input caf-num" type="number" min={1} max={60} value={noticeWithinDays} onChange={(e) => setNoticeWithinDays(e.target.value)} />
                    </div>
                  ) : null}
                </div>
                <div className="caf-field">
                  <label className="caf-label">Title</label>
                  <input className="caf-input" value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} required minLength={3} maxLength={120} />
                </div>
                <div className="caf-field">
                  <label className="caf-label">Message Body</label>
                  <textarea className="caf-textarea" rows={3} value={noticeBody} onChange={(e) => setNoticeBody(e.target.value)} required minLength={3} maxLength={600} />
                </div>
                <button type="submit" className="caf-btn caf-btn-gold self-start" disabled={busy || !selectedId}>
                  Publish In-App Notice
                </button>
              </form>
            </Panel>
          ) : null}
        </>
      )}
    </div>
  );
}
