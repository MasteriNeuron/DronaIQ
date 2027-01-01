"use client";

import { RecordSelect } from "@/components/admin/RecordSelect";
import { PersonSelect } from "@/components/admin/PersonSelect";
import React, { useCallback, useEffect, useState } from "react";
import {
  cafeteriaApi,
  daysAgoIstDate,
  formatPaise,
  hasCapability,
  mapCafeteriaError,
  parseRupeesToPaise,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaEnrollment,
  type CafeteriaFacility,
  type CafeteriaMealPlan,
  type EnrollmentStatus,
  type MealPlanKind,
  type SubjectKind,
} from "../_lib/api";
import {
  CapabilityNotice,
  EmptyState,
  ErrorBanner,
  FacilitySelector,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/CafeteriaUI";
import { ALL_DAYS, lowerCode } from "../_lib/codes";

export function MealPlansConsole() {
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [facilityDetail, setFacilityDetail] = useState<CafeteriaFacility | null>(null);
  const [caps, setCaps] = useState<CafeteriaCapability[]>([]);
  const [plans, setPlans] = useState<CafeteriaMealPlan[]>([]);
  const [enrollments, setEnrollments] = useState<CafeteriaEnrollment[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Plan form
  const [planCode, setPlanCode] = useState("");
  const [planName, setPlanName] = useState("");
  const [planKind, setPlanKind] = useState<MealPlanKind>("day_scholar");
  const [planWindowIds, setPlanWindowIds] = useState<string[]>([]);
  const [planFeeStructureId, setPlanFeeStructureId] = useState("");
  const [planAllowCharge, setPlanAllowCharge] = useState(true);

  // Enrollment form
  const [enrPlanId, setEnrPlanId] = useState("");
  const [enrSubject, setEnrSubject] = useState<SubjectKind>("student");
  const [enrSubjectId, setEnrSubjectId] = useState("");
  const [enrGuestName, setEnrGuestName] = useState("");
  const [enrHostelId, setEnrHostelId] = useState("");
  const [enrValidFrom, setEnrValidFrom] = useState(todayIstDate());
  const [enrValidTo, setEnrValidTo] = useState("");
  const [enrChargeLimit, setEnrChargeLimit] = useState("1000.00");
  const [enrSponsorNote, setEnrSponsorNote] = useState("");

  // Student meals modal
  const [studentMealsId, setStudentMealsId] = useState<string | null>(null);
  const [studentMealsData, setStudentMealsData] = useState<Record<string, unknown> | null>(null);

  const loadData = useCallback(async (facId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const facRes = await cafeteriaApi.listFacilities();
      const list = facRes.facilities ?? [];
      setFacilities(list);
      const targetId = facId || selectedId || list[0]?.id || "";
      if (targetId && targetId !== selectedId) setSelectedId(targetId);

      if (targetId) {
        const [fDet, planRes, enrRes] = await Promise.all([
          cafeteriaApi.getFacility(targetId),
          cafeteriaApi.listPlans(targetId),
          cafeteriaApi.listEnrollments({
            facility_id: targetId,
            status: (statusFilter || undefined) as EnrollmentStatus | undefined,
          }),
        ]);
        setFacilityDetail(fDet);
        setCaps(fDet.my_capabilities ?? facRes.my_capabilities ?? []);
        const pList = planRes.plans ?? [];
        setPlans(pList);
        if (!enrPlanId && pList[0]) setEnrPlanId(pList[0].id);
        setEnrollments(enrRes.enrollments ?? []);
      } else {
        setCaps(facRes.my_capabilities ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId, statusFilter, enrPlanId]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, statusFilter, loadData]);

  const canManagePlans = hasCapability(caps, ["setup", "menu", "approve"]);

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    setError(null);
    setSuccess(null);
    if (planWindowIds.length === 0) {
      setError(
        (facilityDetail?.windows ?? []).length === 0
          ? "This facility has no service windows yet. Add one under Setup, then come back to create the meal plan."
          : "Choose at least one service window for this meal plan.",
      );
      return;
    }
    setBusy(true);
    try {
      await cafeteriaApi.savePlan(selectedId, {
        code: lowerCode(planCode),
        name: planName.trim(),
        kind: planKind,
        window_ids: planWindowIds,
        days: ALL_DAYS,
        fee_structure_id: planFeeStructureId.trim() || null,
        allow_charge: planAllowCharge,
        status: "active",
      });
      setPlanCode("");
      setPlanName("");
      setSuccess("Meal plan saved.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !enrPlanId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.enroll(selectedId, {
        plan_id: enrPlanId,
        subject_kind: enrSubject,
        student_id: enrSubject === "student" ? enrSubjectId.trim() : null,
        staff_user_id: enrSubject === "staff" ? enrSubjectId.trim() : null,
        guest_name: enrSubject === "guest" ? enrGuestName.trim() : null,
        hostel_id: enrHostelId.trim() || null,
        valid_from: enrValidFrom,
        valid_to: enrValidTo || null,
        charge_limit_paise: parseRupeesToPaise(enrChargeLimit),
        sponsor_note: enrSponsorNote.trim() || undefined,
      });
      setEnrSubjectId("");
      setEnrGuestName("");
      setEnrSponsorNote("");
      setSuccess("Enrollment created.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleChangeEnrollment = async (enr: CafeteriaEnrollment, nextStatus: EnrollmentStatus) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.changeEnrollment(enr.id, {
        status: nextStatus,
        reason: `Status updated to ${nextStatus}`,
        expected_version: enr.version,
      });
      setSuccess(`Enrollment marked ${nextStatus}.`);
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleBillEnrollment = async (enrollmentId: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.billEnrollment(enrollmentId);
      setSuccess("M11 fee billing retry triggered for enrollment.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleInspectStudentMeals = async (studentId: string) => {
    setStudentMealsId(studentId);
    setStudentMealsData(null);
    try {
      const res = await cafeteriaApi.getStudentMeals(studentId, {
        from: daysAgoIstDate(30),
        to: todayIstDate(),
      });
      setStudentMealsData(res);
    } catch (err) {
      setError(mapCafeteriaError(err));
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Entitlements & M11 Fee Billing"
        title="Meal Plans & Member Enrollments"
        subtitle="Configure hostel, day-scholar, staff, guest, sponsored, and subsidised meal plans, enroll members with optimistic-locking updates, retry M11 billing, and inspect student meal history."
        actions={
          <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={(id) => { setSelectedId(id); setPlanWindowIds([]); }} />
        }
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <Panel title="Loading meal plans">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          {!canManagePlans ? <CapabilityNotice required="setup / menu" /> : null}

          <div className="caf-grid-2">
            <Panel title="Create Meal Plan" subtitle="Link service windows and optional M11 fee structure.">
              <form className="flex flex-col gap-3" onSubmit={handleSavePlan}>
                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Plan Code</label>
                    <input className="caf-input" placeholder="hostel_full" value={planCode} onChange={(e) => setPlanCode(e.target.value)} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Plan Name</label>
                    <input className="caf-input" placeholder="Hostel Full Board" value={planName} onChange={(e) => setPlanName(e.target.value)} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Kind</label>
                    <select className="caf-select" value={planKind} onChange={(e) => setPlanKind(e.target.value as MealPlanKind)}>
                      <option value="hostel">Hostel</option>
                      <option value="day_scholar">Day Scholar</option>
                      <option value="staff">Staff</option>
                      <option value="guest">Guest</option>
                      <option value="sponsored">Sponsored</option>
                      <option value="subsidised">Subsidised</option>
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">M11 Fee Structure (optional)</label>
                    <RecordSelect kind="feeStructure" className="caf-input font-mono" value={planFeeStructureId} onChange={setPlanFeeStructureId} />
                  </div>
                </div>
                <p className="caf-label m-0">Service windows for this plan</p>
                {(facilityDetail?.windows ?? []).length === 0 ? (
                  <p className="text-xs text-[#52647C] m-0">No service windows at this facility yet. Add them under Setup first.</p>
                ) : null}
                <div className="flex flex-wrap gap-1.5">
                  {(facilityDetail?.windows ?? []).map((w) => {
                    const active = planWindowIds.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        aria-pressed={active}
                        className={`caf-btn caf-btn-sm ${active ? "caf-btn-primary" : "caf-btn-secondary"}`}
                        onClick={() =>
                          setPlanWindowIds((prev) =>
                            active ? prev.filter((x) => x !== w.id) : [...prev, w.id],
                          )
                        }
                      >
                        {w.name}
                      </button>
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={planAllowCharge} onChange={(e) => setPlanAllowCharge(e.target.checked)} />
                  Allow POS student charges on this plan
                </label>
                <button type="submit" className="caf-btn caf-btn-primary self-start" disabled={busy || !canManagePlans || !selectedId}>
                  Save Meal Plan
                </button>
              </form>
            </Panel>

            <Panel title="Enroll Member" subtitle="Assign student, staff, or guest with validity window and POS charge limit.">
              <form className="flex flex-col gap-3" onSubmit={handleEnroll}>
                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Meal Plan</label>
                    <select className="caf-select" value={enrPlanId} onChange={(e) => setEnrPlanId(e.target.value)} required>
                      <option value="">Select plan</option>
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>{p.name} ({p.kind})</option>
                      ))}
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Member Type</label>
                    <select className="caf-select" value={enrSubject} onChange={(e) => setEnrSubject(e.target.value as SubjectKind)}>
                      <option value="student">Student</option>
                      <option value="staff">Staff</option>
                      <option value="guest">Guest</option>
                    </select>
                  </div>
                  {enrSubject === "guest" ? (
                    <div className="caf-field">
                      <label className="caf-label">Guest Name</label>
                      <input className="caf-input" value={enrGuestName} onChange={(e) => setEnrGuestName(e.target.value)} required minLength={2} />
                    </div>
                  ) : (
                    <div className="caf-field">
                      <label className="caf-label">{enrSubject === "student" ? "Student" : "Staff member"}</label>
                      <PersonSelect kind={enrSubject === "student" ? "student" : "staff"} idField="user" className="caf-input font-mono" value={enrSubjectId} onChange={setEnrSubjectId} required />
                    </div>
                  )}
                  <div className="caf-field">
                    <label className="caf-label">Hostel (optional)</label>
                    <RecordSelect kind="hostel" className="caf-input font-mono" value={enrHostelId} onChange={setEnrHostelId} />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Valid From</label>
                    <input className="caf-input" type="date" value={enrValidFrom} onChange={(e) => setEnrValidFrom(e.target.value)} required />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Valid To (optional)</label>
                    <input className="caf-input" type="date" value={enrValidTo} onChange={(e) => setEnrValidTo(e.target.value)} />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">POS Charge Limit (₹)</label>
                    <input className="caf-input caf-num" value={enrChargeLimit} onChange={(e) => setEnrChargeLimit(e.target.value)} />
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Sponsor Note (optional)</label>
                    <input className="caf-input" value={enrSponsorNote} onChange={(e) => setEnrSponsorNote(e.target.value)} />
                  </div>
                </div>
                <button type="submit" className="caf-btn caf-btn-gold self-start" disabled={busy || !selectedId || !enrPlanId}>
                  Create Enrollment
                </button>
              </form>
            </Panel>
          </div>

          <Panel
            title="Active & Historical Enrollments"
            subtitle="Optimistic-locking status transitions (expected_version) and M11 billing retry."
            actions={
              <select className="caf-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                <option value="">All Statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="cancelled">Cancelled</option>
                <option value="expired">Expired</option>
              </select>
            }
          >
            {enrollments.length === 0 ? (
              <EmptyState title="No enrollments found" description="Enroll students, staff, or guests into a meal plan above." />
            ) : (
              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Plan</th>
                      <th>Validity</th>
                      <th>Charge Limit</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {enrollments.map((enr) => (
                      <tr key={enr.id}>
                        <td>
                          <div className="font-semibold text-xs">{enr.subject_kind}</div>
                          <div className="font-mono text-xs text-[#52647C]">
                            {enr.student_id ?? enr.staff_user_id ?? enr.guest_name ?? "—"}
                          </div>
                        </td>
                        <td>{enr.plan_name ?? enr.plan_id}</td>
                        <td className="caf-num text-xs">{enr.valid_from} → {enr.valid_to ?? "Open"}</td>
                        <td className="caf-num">{formatPaise(enr.charge_limit_paise)}</td>
                        <td><StatusBadge status={enr.status} /></td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            {enr.status === "active" ? (
                              <button type="button" className="caf-btn caf-btn-sm caf-btn-danger" disabled={busy} onClick={() => void handleChangeEnrollment(enr, "suspended")}>
                                Suspend
                              </button>
                            ) : (
                              <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" disabled={busy} onClick={() => void handleChangeEnrollment(enr, "active")}>
                                Reactivate
                              </button>
                            )}
                            <button type="button" className="caf-btn caf-btn-sm caf-btn-gold" disabled={busy} onClick={() => void handleBillEnrollment(enr.id)}>
                              Retry M11 Bill
                            </button>
                            {enr.student_id ? (
                              <button type="button" className="caf-btn caf-btn-sm caf-btn-secondary" onClick={() => void handleInspectStudentMeals(enr.student_id as string)}>
                                Meal History
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}

      <ModalShell open={Boolean(studentMealsId)} title={`Student Meals History — ${studentMealsId ?? ""}`} onClose={() => setStudentMealsId(null)}>
        {studentMealsData ? (
          <pre className="text-xs font-mono whitespace-pre-wrap break-all m-0 bg-[#FAFBFD] p-3 rounded-lg border border-[#10243D]/12">
            {JSON.stringify(studentMealsData, null, 2)}
          </pre>
        ) : (
          <LoadingBlock label="Fetching student meal history..." />
        )}
      </ModalShell>
    </div>
  );
}
