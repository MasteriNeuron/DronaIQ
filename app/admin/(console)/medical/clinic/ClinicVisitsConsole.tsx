"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  PackageOpen,
  Plus,
  RefreshCw,
  ScanLine,
  Stethoscope,
} from "lucide-react";
import { isUuid, medicalApi, type ClinicVisit, type SupplyStockItem } from "../_lib/api";
import {
  formatMedicalDate,
  formatMedicalDateTime,
  MedBadge,
  MedBanner,
  MedEmptyState,
  MedErrorNotice,
  MedPrivacyPill,
  severityTone,
} from "../_components/MedicalUI";

type ClinicTab = "visits" | "inventory";

export function ClinicVisitsConsole() {
  const [tab, setTab] = useState<ClinicTab>("visits");
  const [visits, setVisits] = useState<ClinicVisit[]>([]);
  const [selectedVisit, setSelectedVisit] = useState<ClinicVisit | null>(null);
  const [stock, setStock] = useState<SupplyStockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Open visit form
  const [visitStudentId, setVisitStudentId] = useState("");
  const [visitComplaint, setVisitComplaint] = useState("");
  const [visitTemp, setVisitTemp] = useState("");
  const [visitPulse, setVisitPulse] = useState("");

  // Update / close visit form
  const [editAssessment, setEditAssessment] = useState("");
  const [editTreatment, setEditTreatment] = useState("");
  const [editOutcome, setEditOutcome] = useState<"returned_to_class" | "rested_in_clinic" | "sent_home" | "referred_to_hospital" | "follow_up_needed">("returned_to_class");
  const [editNotify, setEditNotify] = useState(true);

  // Supply & batch forms
  const [supplyName, setSupplyName] = useState("");
  const [supplyCategory, setSupplyCategory] = useState<"medicine" | "first_aid" | "equipment" | "consumable">("first_aid");
  const [supplyUnit, setSupplyUnit] = useState("unit");
  const [supplyReorder, setSupplyReorder] = useState("10");
  const [supplyControlled, setSupplyControlled] = useState(false);

  const [batchSupplyId, setBatchSupplyId] = useState("");
  const [batchNo, setBatchNo] = useState("");
  const [batchExpiry, setBatchExpiry] = useState("");
  const [batchQty, setBatchQty] = useState("20");

  const [dispenseSupplyId, setDispenseSupplyId] = useState("");
  const [dispenseQty, setDispenseQty] = useState("1");

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const [vRes, sRes] = await Promise.allSettled([
        medicalApi.visits.list({ limit: 60 }),
        medicalApi.inventory.list({ expiring_within_days: 30 }),
      ]);
      if (vRes.status === "fulfilled") {
        setVisits(vRes.value.items ?? []);
      } else {
        setError(vRes.reason);
      }
      if (sRes.status === "fulfilled") {
        const items = sRes.value.items ?? [];
        setStock(items);
        const first = items[0];
        if (first) {
          setBatchSupplyId((prev) => prev || first.id);
          setDispenseSupplyId((prev) => prev || first.id);
        }
      } else if (vRes.status === "fulfilled") {
        setError(sRes.reason);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const [vRes, sRes] = await Promise.allSettled([
        medicalApi.visits.list({ limit: 60 }),
        medicalApi.inventory.list({ expiring_within_days: 30 }),
      ]);
      if (!active) return;
      if (vRes.status === "fulfilled") setVisits(vRes.value.items ?? []);
      else setError(vRes.reason);
      if (sRes.status === "fulfilled") {
        const items = sRes.value.items ?? [];
        setStock(items);
        const first = items[0];
        if (first) {
          setBatchSupplyId((prev) => prev || first.id);
          setDispenseSupplyId((prev) => prev || first.id);
        }
      }
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  const selectVisitForEdit = async (id: string) => {
    setError(null);
    try {
      const detail = await medicalApi.visits.get(id);
      setSelectedVisit(detail);
      setEditAssessment(detail.assessment ?? "");
      setEditTreatment(detail.treatment ?? "");
      if (detail.outcome) {
        setEditOutcome(detail.outcome as typeof editOutcome);
      }
    } catch (err) {
      setError(err);
    }
  };

  const runAction = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(okMsg);
      await loadAll();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <section className="med-hero">
        <div className="med-hero-top">
          <div>
            <span className="med-eyebrow">
              <Stethoscope size={13} aria-hidden />
              Infirmary Care &amp; Pharmacy Stock
            </span>
            <h1 className="med-hero-title med-display">Clinic Visits &amp; Medical Inventory</h1>
            <p className="med-hero-subtitle">
              Track student infirmary visits with optimistic version locking, parent notifications on discharge,
              batch-tracked pharmacy stock, and automated expiry scans.
            </p>
          </div>
          <div className="med-hero-actions">
            <MedPrivacyPill label="Campus-Scoped Clinical Queue" />
            <button
              type="button"
              className="med-btn med-btn-ghost"
              onClick={() => {
                setLoading(true);
                void loadAll();
              }}
            >
              <RefreshCw size={15} aria-hidden />
              Refresh
            </button>
          </div>
        </div>
      </section>

      <div className="med-tabs" role="tablist" aria-label="Clinic and inventory views">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "visits"}
          data-active={tab === "visits" ? "true" : "false"}
          className="med-tab"
          onClick={() => setTab("visits")}
        >
          <Stethoscope size={15} aria-hidden />
          Infirmary Visits ({visits.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "inventory"}
          data-active={tab === "inventory" ? "true" : "false"}
          className="med-tab"
          onClick={() => setTab("inventory")}
        >
          <PackageOpen size={15} aria-hidden />
          Medical Inventory ({stock.length})
        </button>
      </div>

      {notice ? <MedBanner tone="success">{notice}</MedBanner> : null}
      {error ? <MedErrorNotice error={error} onRetry={() => void loadAll()} /> : null}

      {tab === "visits" ? (
        <div className="med-grid-2">
          <section className="med-card">
            <div className="med-card-header">
              <div>
                <h2 className="med-card-title med-display">Recent Clinic Visits</h2>
                <p className="med-card-desc">Select a visit to update assessment/treatment or close and notify guardians.</p>
              </div>
            </div>
            {loading ? (
              <div className="med-skeleton" style={{ height: 180 }} />
            ) : visits.length === 0 ? (
              <MedEmptyState
                icon={<Stethoscope size={28} />}
                title="No infirmary visits logged"
                description="Open a new clinic visit on the right to start recording vitals and first-aid care."
              />
            ) : (
              <div className="med-table-wrap">
                <table className="med-table">
                  <thead>
                    <tr>
                      <th>Visit #</th>
                      <th>Student &amp; Complaint</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visits.map((v) => (
                      <tr key={v.id}>
                        <td className="med-tabular" style={{ fontWeight: 600 }}>
                          {v.visit_no}
                          <div style={{ fontSize: "0.73rem", color: "var(--med-muted)" }}>
                            {formatMedicalDateTime(v.visited_at)}
                          </div>
                        </td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{v.student_name ?? v.student_id.slice(0, 8)}</div>
                          <div style={{ fontSize: "0.8rem", color: "var(--med-muted)" }}>{v.complaint}</div>
                        </td>
                        <td>
                          <MedBadge tone={v.status === "open" ? "amber" : "teal"}>
                            {v.outcome ? v.outcome.replace(/_/g, " ") : v.status}
                          </MedBadge>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="med-btn med-btn-secondary med-btn-sm"
                            onClick={() => void selectVisitForEdit(v.id)}
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
            <section className="med-card">
              <div className="med-card-header">
                <div>
                  <h2 className="med-card-title med-display">
                    <Plus size={17} aria-hidden />
                    Open New Clinic Visit
                  </h2>
                </div>
              </div>
              <form
                className="med-form-grid"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!isUuid(visitStudentId)) {
                    setError(new Error("Enter a valid Student UUID."));
                    return;
                  }
                  const vitals: Record<string, string | number> = {};
                  if (visitTemp.trim()) vitals.temp_c = Number(visitTemp) || visitTemp.trim();
                  if (visitPulse.trim()) vitals.pulse_bpm = Number(visitPulse) || visitPulse.trim();
                  void runAction(
                    async () => {
                      const created = await medicalApi.visits.open({
                        student_id: visitStudentId.trim(),
                        complaint: visitComplaint.trim(),
                        ...(Object.keys(vitals).length > 0 ? { vitals } : {}),
                      });
                      setSelectedVisit(created);
                      setVisitComplaint("");
                      setVisitTemp("");
                      setVisitPulse("");
                    },
                    "Clinic visit opened.",
                  );
                }}
              >
                <div className="med-field med-field-full">
                  <label className="med-label">Student UUID</label>
                  <input className="med-input med-tabular" value={visitStudentId} onChange={(e) => setVisitStudentId(e.target.value)} required placeholder="Student UUID" />
                </div>
                <div className="med-field med-field-full">
                  <label className="med-label">Presenting Complaint</label>
                  <textarea className="med-textarea" value={visitComplaint} onChange={(e) => setVisitComplaint(e.target.value)} required placeholder="e.g. Feverish and mild headache after sports period" />
                </div>
                <div className="med-field">
                  <label className="med-label">Temperature (°C)</label>
                  <input className="med-input med-tabular" value={visitTemp} onChange={(e) => setVisitTemp(e.target.value)} placeholder="e.g. 37.8" />
                </div>
                <div className="med-field">
                  <label className="med-label">Pulse (bpm)</label>
                  <input className="med-input med-tabular" value={visitPulse} onChange={(e) => setVisitPulse(e.target.value)} placeholder="e.g. 88" />
                </div>
                <div className="med-field-full">
                  <button type="submit" className="med-btn med-btn-primary" disabled={busy}>
                    Open Visit
                  </button>
                </div>
              </form>
            </section>

            {selectedVisit ? (
              <section className="med-card">
                <div className="med-card-header">
                  <div>
                    <h2 className="med-card-title med-display">
                      Visit {selectedVisit.visit_no}
                      <MedBadge tone="gold">v{selectedVisit.version}</MedBadge>
                      <MedBadge tone={selectedVisit.status === "open" ? "amber" : "teal"}>{selectedVisit.status}</MedBadge>
                    </h2>
                    <p className="med-card-desc">{selectedVisit.complaint}</p>
                  </div>
                </div>
                <div className="med-form-grid">
                  <div className="med-field med-field-full">
                    <label className="med-label">Assessment</label>
                    <textarea className="med-textarea" value={editAssessment} onChange={(e) => setEditAssessment(e.target.value)} />
                  </div>
                  <div className="med-field med-field-full">
                    <label className="med-label">Treatment / First-Aid Provided</label>
                    <textarea className="med-textarea" value={editTreatment} onChange={(e) => setEditTreatment(e.target.value)} />
                  </div>
                  <div className="med-field">
                    <label className="med-label">Outcome</label>
                    <select className="med-select" value={editOutcome} onChange={(e) => setEditOutcome(e.target.value as typeof editOutcome)}>
                      <option value="returned_to_class">Returned to class</option>
                      <option value="rested_in_clinic">Rested in clinic</option>
                      <option value="sent_home">Sent home</option>
                      <option value="referred_to_hospital">Referred to hospital</option>
                      <option value="follow_up_needed">Follow-up needed</option>
                    </select>
                  </div>
                  <div className="med-field" style={{ justifyContent: "flex-end" }}>
                    <label className="med-checkbox-row">
                      <input type="checkbox" checked={editNotify} onChange={(e) => setEditNotify(e.target.checked)} />
                      Notify guardians on close
                    </label>
                  </div>
                  <div className="med-field-full" style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
                    <button
                      type="button"
                      className="med-btn med-btn-secondary"
                      disabled={busy || selectedVisit.status === "closed"}
                      onClick={() =>
                        void runAction(async () => {
                          const updated = await medicalApi.visits.update(selectedVisit.id, {
                            assessment: editAssessment.trim() || undefined,
                            treatment: editTreatment.trim() || undefined,
                            outcome: editOutcome,
                            expected_version: selectedVisit.version,
                          });
                          setSelectedVisit(updated);
                        }, "Visit notes updated (version verified).")
                      }
                    >
                      Save Assessment
                    </button>
                    <button
                      type="button"
                      className="med-btn med-btn-primary"
                      disabled={busy || selectedVisit.status === "closed"}
                      onClick={() =>
                        void runAction(async () => {
                          const closed = await medicalApi.visits.close(selectedVisit.id, {
                            outcome: editOutcome,
                            treatment: editTreatment.trim() || undefined,
                            notify_guardians: editNotify,
                          });
                          setSelectedVisit(closed);
                        }, "Visit closed and guardian notification queued if selected.")
                      }
                    >
                      <CheckCircle2 size={15} aria-hidden />
                      Close Visit
                    </button>
                  </div>
                </div>
              </section>
            ) : null}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem" }}>
          <section className="med-card">
            <div className="med-card-header">
              <div>
                <h2 className="med-card-title med-display">Infirmary Supplies &amp; Expiry Watch (30 Days)</h2>
                <p className="med-card-desc">
                  FEFO batch tracking with automatic reorder and expiry warnings.
                </p>
              </div>
              <button
                type="button"
                className="med-btn med-btn-gold med-btn-sm"
                disabled={busy}
                onClick={() =>
                  void runAction(async () => {
                    const res = await medicalApi.inventory.expiryScan();
                    setNotice(
                      `Expiry scan complete: ${res.expired_batches} expired batch(es) discarded; ${res.immunizations_marked_overdue} immunization(s) marked overdue.`,
                    );
                  }, "Expiry scan completed.")
                }
              >
                <ScanLine size={14} aria-hidden />
                Run Expiry Scan
              </button>
            </div>

            {loading ? (
              <div className="med-skeleton" style={{ height: 160 }} />
            ) : stock.length === 0 ? (
              <MedEmptyState
                icon={<PackageOpen size={28} />}
                title="No medical supplies configured"
                description="Add medicines, first-aid supplies, or consumables below to begin batch tracking."
              />
            ) : (
              <div className="med-table-wrap">
                <table className="med-table">
                  <thead>
                    <tr>
                      <th>Supply</th>
                      <th>On Hand</th>
                      <th>Expiring (30d)</th>
                      <th>Next Expiry</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stock.map((s) => (
                      <tr key={s.id}>
                        <td>
                          <div style={{ fontWeight: 600 }}>{s.name}</div>
                          <div style={{ fontSize: "0.75rem", color: "var(--med-muted)" }}>
                            {s.category.replace("_", " ")} · Unit: {s.unit} {s.controlled ? "· Controlled" : ""}
                          </div>
                        </td>
                        <td className="med-tabular" style={{ fontWeight: 700 }}>
                          {s.on_hand} {s.unit}
                          <div style={{ fontSize: "0.72rem", color: "var(--med-muted)" }}>Reorder ≤ {s.reorder_level}</div>
                        </td>
                        <td className="med-tabular">{s.expiring_soon}</td>
                        <td className="med-tabular">{formatMedicalDate(s.next_expiry)}</td>
                        <td>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
                            {s.below_reorder ? (
                              <MedBadge tone="coral">
                                <AlertTriangle size={11} aria-hidden /> Low Stock
                              </MedBadge>
                            ) : (
                              <MedBadge tone="teal">Stocked</MedBadge>
                            )}
                            {s.expiring_soon > 0 ? <MedBadge tone={severityTone("overdue")}>Expiring Soon</MedBadge> : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="med-grid-3">
            <form
              className="med-card"
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(async () => {
                  await medicalApi.inventory.saveSupply({
                    name: supplyName.trim(),
                    category: supplyCategory,
                    unit: supplyUnit.trim() || "unit",
                    reorder_level: Number(supplyReorder) || 0,
                    controlled: supplyControlled,
                    active: true,
                  });
                  setSupplyName("");
                }, "Supply item created.");
              }}
            >
              <h3 className="med-card-title med-display">Add Supply Item</h3>
              <div className="med-field">
                <label className="med-label">Name</label>
                <input className="med-input" value={supplyName} onChange={(e) => setSupplyName(e.target.value)} required placeholder="e.g. Sterile Gauze Pads" />
              </div>
              <div className="med-field">
                <label className="med-label">Category</label>
                <select className="med-select" value={supplyCategory} onChange={(e) => setSupplyCategory(e.target.value as typeof supplyCategory)}>
                  <option value="first_aid">First Aid</option>
                  <option value="medicine">Medicine</option>
                  <option value="equipment">Equipment</option>
                  <option value="consumable">Consumable</option>
                </select>
              </div>
              <div className="med-form-grid">
                <div className="med-field">
                  <label className="med-label">Unit</label>
                  <input className="med-input" value={supplyUnit} onChange={(e) => setSupplyUnit(e.target.value)} />
                </div>
                <div className="med-field">
                  <label className="med-label">Reorder Level</label>
                  <input className="med-input med-tabular" type="number" min={0} value={supplyReorder} onChange={(e) => setSupplyReorder(e.target.value)} />
                </div>
              </div>
              <label className="med-checkbox-row">
                <input type="checkbox" checked={supplyControlled} onChange={(e) => setSupplyControlled(e.target.checked)} />
                Controlled medication / restricted item
              </label>
              <button type="submit" className="med-btn med-btn-primary" disabled={busy || !supplyName.trim()}>
                Save Supply
              </button>
            </form>

            <form
              className="med-card"
              onSubmit={(e) => {
                e.preventDefault();
                if (!batchSupplyId) return;
                void runAction(async () => {
                  await medicalApi.inventory.receive(batchSupplyId, {
                    batch_no: batchNo.trim(),
                    expiry_on: batchExpiry,
                    qty: Number(batchQty),
                  });
                  setBatchNo("");
                }, "Batch received into medical stock.");
              }}
            >
              <h3 className="med-card-title med-display">Receive Stock Batch</h3>
              <div className="med-field">
                <label className="med-label">Supply</label>
                <select className="med-select" value={batchSupplyId} onChange={(e) => setBatchSupplyId(e.target.value)} required>
                  <option value="">Select supply…</option>
                  {stock.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="med-field">
                <label className="med-label">Batch Number</label>
                <input className="med-input med-tabular" value={batchNo} onChange={(e) => setBatchNo(e.target.value)} required placeholder="e.g. B2026-09A" />
              </div>
              <div className="med-field">
                <label className="med-label">Expiry Date (must be future)</label>
                <input className="med-input" type="date" value={batchExpiry} onChange={(e) => setBatchExpiry(e.target.value)} required />
              </div>
              <div className="med-field">
                <label className="med-label">Quantity Received</label>
                <input className="med-input med-tabular" type="number" min={1} value={batchQty} onChange={(e) => setBatchQty(e.target.value)} required />
              </div>
              <button type="submit" className="med-btn med-btn-secondary" disabled={busy || !batchSupplyId}>
                Receive Batch
              </button>
            </form>

            <form
              className="med-card"
              onSubmit={(e) => {
                e.preventDefault();
                if (!dispenseSupplyId) return;
                void runAction(async () => {
                  await medicalApi.inventory.dispense(dispenseSupplyId, { qty: Number(dispenseQty) });
                }, "Stock dispensed (FEFO).");
              }}
            >
              <h3 className="med-card-title med-display">Dispense Stock (FEFO)</h3>
              <p className="med-card-desc">Automatically deducts from the earliest unexpired batch.</p>
              <div className="med-field">
                <label className="med-label">Supply</label>
                <select className="med-select" value={dispenseSupplyId} onChange={(e) => setDispenseSupplyId(e.target.value)} required>
                  <option value="">Select supply…</option>
                  {stock.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} (On hand: {s.on_hand})
                    </option>
                  ))}
                </select>
              </div>
              <div className="med-field">
                <label className="med-label">Quantity</label>
                <input className="med-input med-tabular" type="number" min={1} value={dispenseQty} onChange={(e) => setDispenseQty(e.target.value)} required />
              </div>
              <button type="submit" className="med-btn med-btn-secondary" disabled={busy || !dispenseSupplyId}>
                Dispense Stock
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
