"use client";

import { PersonSelect } from "@/components/admin/PersonSelect";
import React, { useCallback, useEffect, useState } from "react";
import {
  cafeteriaApi,
  formatDateTimeIst,
  hasCapability,
  makeIdempotencyKey,
  mapCafeteriaError,
  mapEligibilityReason,
  todayIstDate,
  type CafeteriaCapability,
  type CafeteriaFacility,
  type CafeteriaMealIssue,
  type SubjectKind,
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

interface HostelRow {
  student_id?: string;
  student_name?: string;
  name?: string;
  class_name?: string;
  section?: string;
  room_code?: string;
  room_number?: string;
  away?: boolean;
  is_away?: boolean;
  enrolled?: boolean;
  served?: boolean;
}

export function IssuanceConsole() {
  const [facilities, setFacilities] = useState<CafeteriaFacility[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [facilityDetail, setFacilityDetail] = useState<CafeteriaFacility | null>(null);
  const [caps, setCaps] = useState<CafeteriaCapability[]>([]);
  const [windowId, setWindowId] = useState("");
  const [serviceDate, setServiceDate] = useState(todayIstDate());
  const [issues, setIssues] = useState<CafeteriaMealIssue[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Eligibility & Issuance form
  const [subjectKind, setSubjectKind] = useState<SubjectKind>("student");
  const [subjectId, setSubjectId] = useState("");
  const [guestName, setGuestName] = useState("");
  const [counterId, setCounterId] = useState("");
  const [issueKind, setIssueKind] = useState<"entitlement" | "exception">("entitlement");
  const [exceptionReason, setExceptionReason] = useState("");
  const [eligibilityResult, setEligibilityResult] = useState<{
    eligible: boolean;
    message: string;
    planName?: string;
  } | null>(null);

  // M31 Hostel Mess Roster
  const [hostels, setHostels] = useState<Array<{ id: string; name: string; code?: string }>>([]);
  const [hostelId, setHostelId] = useState("");
  const [hostelRoster, setHostelRoster] = useState<HostelRow[]>([]);
  const [hostelUnavailableMsg, setHostelUnavailableMsg] = useState<string | null>(null);

  const loadData = useCallback(async (facId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const [facRes, hostelRes] = await Promise.all([
        cafeteriaApi.listFacilities(),
        cafeteriaApi.listM31Hostels().catch(() => ({ hostels: [] })),
      ]);
      const list = facRes.facilities ?? [];
      setFacilities(list);
      setHostels(hostelRes.hostels ?? []);

      const targetId = facId || selectedId || list[0]?.id || "";
      if (targetId && targetId !== selectedId) setSelectedId(targetId);

      if (targetId) {
        const fDet = await cafeteriaApi.getFacility(targetId);
        setFacilityDetail(fDet);
        setCaps(fDet.my_capabilities ?? facRes.my_capabilities ?? []);
        const activeWin = windowId || fDet.windows?.[0]?.id || "";
        if (activeWin && !windowId) setWindowId(activeWin);

        const issueRes = await cafeteriaApi.listIssues({
          facility_id: targetId,
          date: serviceDate,
          window_id: activeWin || undefined,
        });
        setIssues(issueRes.issues ?? []);
      } else {
        setCaps(facRes.my_capabilities ?? []);
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setLoading(false);
    }
  }, [selectedId, windowId, serviceDate]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, windowId, serviceDate, loadData]);

  const canServe = hasCapability(caps, "serve");
  const canApproveException = hasCapability(caps, "approve");

  const handleCheckEligibility = async () => {
    if (!selectedId || !windowId) return;
    setBusy(true);
    setError(null);
    setEligibilityResult(null);
    try {
      const res = await cafeteriaApi.checkEligibility(selectedId, {
        window_id: windowId,
        subject_kind: subjectKind,
        student_id: subjectKind === "student" ? subjectId.trim() : null,
        staff_user_id: subjectKind === "staff" ? subjectId.trim() : null,
        guest_name: subjectKind === "guest" ? guestName.trim() : null,
      });
      if (res.eligible) {
        setEligibilityResult({
          eligible: true,
          message: `Eligible for meal issuance${res.plan_name ? ` under plan "${res.plan_name}"` : ""}.`,
          planName: res.plan_name,
        });
      } else {
        setEligibilityResult({
          eligible: false,
          message: mapEligibilityReason(res.reason),
        });
      }
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleIssueMeal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !windowId) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      await cafeteriaApi.issueMeal(selectedId, {
        window_id: windowId,
        subject_kind: subjectKind,
        student_id: subjectKind === "student" ? subjectId.trim() : null,
        staff_user_id: subjectKind === "staff" ? subjectId.trim() : null,
        guest_name: subjectKind === "guest" ? guestName.trim() : null,
        counter_id: counterId || null,
        kind: issueKind,
        reason: issueKind === "exception" ? exceptionReason.trim() : undefined,
        idempotency_key: makeIdempotencyKey("issue"),
      });
      setSuccess(`Meal issued (${issueKind}).`);
      setEligibilityResult(null);
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVoidIssue = async (issueId: string) => {
    setBusy(true);
    setError(null);
    try {
      await cafeteriaApi.voidIssue(issueId, "Voided by serving desk supervisor");
      setSuccess("Meal issue voided.");
      await loadData(selectedId);
    } catch (err) {
      setError(mapCafeteriaError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleLoadHostelMess = async () => {
    if (!selectedId || !windowId || !hostelId) return;
    setBusy(true);
    setError(null);
    setHostelUnavailableMsg(null);
    try {
      const [cafMess, m31Roster] = await Promise.all([
        cafeteriaApi.getHostelMess(hostelId, {
          facility_id: selectedId,
          window_id: windowId,
          on: serviceDate,
        }),
        cafeteriaApi.getM31MessRoster(hostelId, serviceDate).catch(() => null),
      ]);

      if (cafMess.status === "hostel_unavailable" || cafMess.error === "hostel_unavailable") {
        setHostelRoster([]);
        setHostelUnavailableMsg(mapEligibilityReason("hostel_unavailable"));
        return;
      }

      const rawRows =
        (Array.isArray(cafMess.roster) ? cafMess.roster : null) ??
        (Array.isArray(cafMess.residents) ? cafMess.residents : null) ??
        (Array.isArray(m31Roster?.roster) ? m31Roster.roster : null) ??
        [];
      setHostelRoster(rawRows as HostelRow[]);
    } catch (err) {
      const mapped = mapCafeteriaError(err);
      if (mapped.toLowerCase().includes("hostel")) {
        setHostelUnavailableMsg(mapped);
      } else {
        setError(mapped);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        eyebrow="Serving Desk & Hostel Mess"
        title="Meal Issuance & M31 Hostel Mess Roster"
        subtitle="Verify live meal plan eligibility, issue entitlement or manager-approved exception meals, void erroneous issues, and check M31 hostel boarder rosters."
        actions={
          <FacilitySelector facilities={facilities} selectedId={selectedId} onChange={setSelectedId} />
        }
      />

      <BoundaryDisclosure
        title="M31 Hostel & M22 Medical Privacy Boundary"
        text="Hostel Mess Roster displays ONLY student name, class, room, and away/enrolled/served status from M31 hst_mess_roster_v1. Zero M22 medical or dietary records are read or displayed."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      {loading ? (
        <Panel title="Loading serving desk">
          <LoadingBlock />
        </Panel>
      ) : (
        <>
          {!canServe ? <CapabilityNotice required="serve" /> : null}

          <div className="caf-grid-2">
            <Panel title="Check Eligibility & Issue Meal" subtitle="Server enforces duplicate prevention, closures, and hostel away status.">
              <form className="flex flex-col gap-3" onSubmit={handleIssueMeal}>
                <div className="caf-form-grid">
                  <div className="caf-field">
                    <label className="caf-label">Service Window</label>
                    <select className="caf-select" value={windowId} onChange={(e) => setWindowId(e.target.value)} required>
                      <option value="">Select window</option>
                      {(facilityDetail?.windows ?? []).map((w) => (
                        <option key={w.id} value={w.id}>{w.name} ({w.starts_at}–{w.ends_at})</option>
                      ))}
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Serving Counter (optional)</label>
                    <select className="caf-select" value={counterId} onChange={(e) => setCounterId(e.target.value)}>
                      <option value="">Any counter</option>
                      {(facilityDetail?.counters ?? []).map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="caf-field">
                    <label className="caf-label">Subject Type</label>
                    <select className="caf-select" value={subjectKind} onChange={(e) => setSubjectKind(e.target.value as SubjectKind)}>
                      <option value="student">Student</option>
                      <option value="staff">Staff</option>
                      <option value="guest">Guest</option>
                    </select>
                  </div>
                  {subjectKind === "guest" ? (
                    <div className="caf-field">
                      <label className="caf-label">Guest Name</label>
                      <input className="caf-input" value={guestName} onChange={(e) => setGuestName(e.target.value)} required />
                    </div>
                  ) : (
                    <div className="caf-field">
                      <label className="caf-label">{subjectKind === "student" ? "Student" : "Staff member"}</label>
                      <PersonSelect kind={subjectKind === "student" ? "student" : "staff"} idField="user" className="caf-input font-mono" value={subjectId} onChange={setSubjectId} required />
                    </div>
                  )}
                  <div className="caf-field">
                    <label className="caf-label">Issuance Kind</label>
                    <select className="caf-select" value={issueKind} onChange={(e) => setIssueKind(e.target.value as "entitlement" | "exception")}>
                      <option value="entitlement">Entitlement (Standard)</option>
                      <option value="exception" disabled={!canApproveException}>
                        Exception (Manager Approval Required)
                      </option>
                    </select>
                  </div>
                </div>

                {issueKind === "exception" ? (
                  <div className="caf-field">
                    <label className="caf-label">Exception Reason (required, min 3 chars)</label>
                    <input className="caf-input" value={exceptionReason} onChange={(e) => setExceptionReason(e.target.value)} required minLength={3} />
                  </div>
                ) : null}

                {eligibilityResult ? (
                  <div className={`caf-alert ${eligibilityResult.eligible ? "caf-alert-success" : "caf-alert-danger"}`}>
                    <div>
                      <strong>{eligibilityResult.eligible ? "Eligible:" : "Blocked:"}</strong> {eligibilityResult.message}
                    </div>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <button type="button" className="caf-btn caf-btn-secondary" disabled={busy || !selectedId || !windowId} onClick={() => void handleCheckEligibility()}>
                    Check Eligibility
                  </button>
                  <button type="submit" className="caf-btn caf-btn-primary" disabled={busy || !canServe || !selectedId || !windowId}>
                    Issue Meal
                  </button>
                </div>
              </form>
            </Panel>

            <Panel
              title="M31 Hostel Mess Roster"
              subtitle="Live boarder roster for the selected hostel, facility, and service window."
            >
              <div className="flex flex-wrap items-end gap-2 mb-3">
                <div className="caf-field flex-1">
                  <label className="caf-label">Hostel (M31)</label>
                  <select className="caf-select" value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
                    <option value="">Select hostel</option>
                    {hostels.map((h) => (
                      <option key={h.id} value={h.id}>{h.name} {h.code ? `(${h.code})` : ""}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  className="caf-btn caf-btn-gold"
                  disabled={busy || !hostelId || !selectedId || !windowId}
                  onClick={() => void handleLoadHostelMess()}
                >
                  Load Roster
                </button>
              </div>

              {hostelUnavailableMsg ? (
                <div className="caf-alert caf-alert-danger mb-3">{hostelUnavailableMsg}</div>
              ) : null}

              {hostelRoster.length === 0 ? (
                <EmptyState
                  title="No hostel roster loaded"
                  description="Select a hostel and service window, then click Load Roster to view boarders."
                />
              ) : (
                <div className="caf-table-wrap">
                  <table className="caf-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Class</th>
                        <th>Room</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hostelRoster.map((row, idx) => (
                        <tr key={row.student_id ?? idx}>
                          <td className="font-semibold">{row.student_name ?? row.name ?? row.student_id ?? "—"}</td>
                          <td>{row.class_name ?? "—"} {row.section ?? ""}</td>
                          <td className="font-mono text-xs">{row.room_code ?? row.room_number ?? "—"}</td>
                          <td>
                            <div className="flex flex-wrap gap-1">
                              {row.away || row.is_away ? <StatusBadge status="away" /> : null}
                              {row.enrolled ? <StatusBadge status="active" /> : null}
                              {row.served ? <StatusBadge status="issued" /> : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>

          <Panel
            title="Meals Issued Log"
            subtitle="All meals issued for the selected facility and date."
            actions={
              <input className="caf-input" type="date" value={serviceDate} onChange={(e) => setServiceDate(e.target.value)} />
            }
          >
            {issues.length === 0 ? (
              <EmptyState title="No meals issued yet" description="Issued meals for this date and window will appear here." />
            ) : (
              <div className="caf-table-wrap">
                <table className="caf-table">
                  <thead>
                    <tr>
                      <th>Time (IST)</th>
                      <th>Subject</th>
                      <th>Kind</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {issues.map((iss) => (
                      <tr key={iss.id}>
                        <td className="caf-num text-xs">{formatDateTimeIst(iss.issued_at)}</td>
                        <td className="font-mono text-xs">{iss.student_id ?? iss.staff_user_id ?? iss.guest_name ?? "—"}</td>
                        <td><StatusBadge status={iss.kind} /></td>
                        <td><StatusBadge status={iss.status} /></td>
                        <td>
                          {iss.status !== "voided" ? (
                            <button
                              type="button"
                              className="caf-btn caf-btn-sm caf-btn-danger"
                              disabled={busy || !canServe}
                              onClick={() => void handleVoidIssue(iss.id)}
                            >
                              Void Issue
                            </button>
                          ) : (
                            <span className="text-xs text-[#52647C]">Voided</span>
                          )}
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
    </div>
  );
}
