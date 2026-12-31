"use client";

import { useEffect, useMemo, useState } from "react";
import {
  computeGrossAndNetPaise,
  formatInrFromPaise,
  hrApi,
  parseRupeesToPaise,
  type PayrollAdjustmentRecord,
  type PayrollRunRecord,
  type PayrollSlipRecord,
  type SalaryStructureRecord,
  type StaffMember,
} from "../_lib/api";
import type { HrDirectory } from "../_lib/directory";
import { EmptyState, HrCard, InlineBanner, KpiTile, ModalDialog, StatusBadge } from "../_components/HrUI";

type TabId = "runs" | "structures" | "adjustments";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.runs)) return obj.runs as T[];
    if (Array.isArray(obj.slips)) return obj.slips as T[];
    if (Array.isArray(obj.staff)) return obj.staff as T[];
  }
  return [];
}

function runStatusTone(status: string): "slate" | "amber" | "sky" | "emerald" {
  if (status === "locked") return "emerald";
  if (status === "approved") return "sky";
  if (status === "pending_approval") return "amber";
  return "slate";
}

export function PayrollConsole({ directory }: { directory: HrDirectory }) {
  const [tab, setTab] = useState<TabId>("runs");
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [runs, setRuns] = useState<PayrollRunRecord[]>([]);
  const [structures, setStructures] = useState<SalaryStructureRecord[]>([]);
  const [adjustments, setAdjustments] = useState<PayrollAdjustmentRecord[]>([]);

  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [selectedRun, setSelectedRun] = useState<PayrollRunRecord | null>(null);
  const [slips, setSlips] = useState<PayrollSlipRecord[]>([]);
  const [runDetailLoading, setRunDetailLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Generate Run Modal
  const [showGenRun, setShowGenRun] = useState(false);
  const [genSessionId, setGenSessionId] = useState(directory.defaultSessionId);
  const [genYear, setGenYear] = useState(String(directory.currentYear));
  const [genMonth, setGenMonth] = useState(String(directory.currentMonth));
  const [genWorkingDays, setGenWorkingDays] = useState("26");

  // Edit Slip Modal
  const [editingSlip, setEditingSlip] = useState<PayrollSlipRecord | null>(null);
  const [editLopDays, setEditLopDays] = useState("0");
  const [editAdjRs, setEditAdjRs] = useState("0");
  const [editAdjNote, setEditAdjNote] = useState("");

  // Printable Payslip Modal
  const [printingSlip, setPrintingSlip] = useState<PayrollSlipRecord | null>(null);

  // Create Salary Structure Modal
  const [showCreateStruct, setShowCreateStruct] = useState(false);
  const [structStaffId, setStructStaffId] = useState("");
  const [structEffectiveFrom, setStructEffectiveFrom] = useState(directory.todayYmd);
  const [structBasicRs, setStructBasicRs] = useState("30000");
  const [structHraRs, setStructHraRs] = useState("12000");
  const [structDaRs, setStructDaRs] = useState("3000");
  const [structSpecialRs, setStructSpecialRs] = useState("5000");
  const [structPf, setStructPf] = useState(true);
  const [structEsic, setStructEsic] = useState(false);
  const [structPtState, setStructPtState] = useState("MH");
  const [structTdsRs, setStructTdsRs] = useState("0");
  const [structBankIfsc, setStructBankIfsc] = useState("");
  const [structBankLast4, setStructBankLast4] = useState("");

  // Create Adjustment Modal
  const [showCreateAdj, setShowCreateAdj] = useState(false);
  const [adjStaffId, setAdjStaffId] = useState("");
  const [adjYear, setAdjYear] = useState(String(directory.currentYear));
  const [adjMonth, setAdjMonth] = useState(String(directory.currentMonth));
  const [adjType, setAdjType] = useState<
    "bonus" | "incentive" | "overtime" | "arrear" | "revision_diff" | "deduction"
  >("bonus");
  const [adjAmountRs, setAdjAmountRs] = useState("2500");
  const [adjReason, setAdjReason] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      hrApi.listStaff().catch(() => ({ items: [] })),
      hrApi.listPayrollRuns().catch(() => ({ items: [] })),
      hrApi.listSalaryStructures().catch(() => ({ items: [] })),
      hrApi.listAdjustments().catch(() => ({ items: [] })),
    ])
      .then(([staffRes, runsRes, structRes, adjRes]) => {
        if (!active) return;
        const loadedRuns = unwrapList<PayrollRunRecord>(runsRes);
        setStaff(unwrapList<StaffMember>(staffRes));
        setRuns(loadedRuns);
        setStructures(unwrapList<SalaryStructureRecord>(structRes));
        setAdjustments(unwrapList<PayrollAdjustmentRecord>(adjRes));
        setSelectedRunId((prev) => prev || loadedRuns[0]?.id || "");
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load payroll data");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  useEffect(() => {
    if (!selectedRunId) return;
    let active = true;
    hrApi
      .getPayrollRunDetail(selectedRunId)
      .then((detail) => {
        if (!active) return;
        const runObj = (detail.run ?? detail) as PayrollRunRecord;
        setSelectedRun(runObj);
        setSlips(Array.isArray(detail.slips) ? detail.slips : []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load payroll run details");
      })
      .finally(() => {
        if (active) setRunDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedRunId, refreshTick]);

  const staffMap = useMemo(() => {
    const map = new Map<string, StaffMember>();
    for (const s of staff) map.set(s.id, s);
    return map;
  }, [staff]);

  const activeStaff = useMemo(() => staff.filter((s) => s.status !== "exited"), [staff]);

  const structPreview = useMemo(() => {
    const basic = parseRupeesToPaise(structBasicRs) ?? 0;
    const hra = parseRupeesToPaise(structHraRs) ?? 0;
    const da = parseRupeesToPaise(structDaRs) ?? 0;
    const spec = parseRupeesToPaise(structSpecialRs) ?? 0;
    const tds = parseRupeesToPaise(structTdsRs) ?? 0;
    return computeGrossAndNetPaise({
      basic_paise: basic,
      hra_paise: hra,
      da_paise: da,
      special_allowance_paise: spec,
      tds_paise: tds,
    });
  }, [structBasicRs, structHraRs, structDaRs, structSpecialRs, structTdsRs]);

  const kpis = useMemo(() => {
    const totalRuns = runs.length;
    const latest = runs[0];
    const pendingRuns = runs.filter((r) => r.status === "pending_approval").length;
    return {
      totalRuns,
      pendingRuns,
      structuresCount: structures.length,
      latestNet: latest ? formatInrFromPaise(latest.total_net_paise) : "₹0",
      latestPeriod: latest
        ? `${MONTH_NAMES[(latest.pay_month - 1) % 12] ?? latest.pay_month} ${latest.pay_year}`
        : "No runs yet",
    };
  }, [runs, structures]);

  function selectRun(runId: string) {
    setRunDetailLoading(true);
    setSelectedRunId(runId);
  }

  async function handleGenerateRun(e: React.FormEvent) {
    e.preventDefault();
    if (!genSessionId) {
      setError("Select an academic session to generate payroll.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await hrApi.generatePayrollRun({
        academic_session_id: genSessionId,
        pay_year: Number(genYear),
        pay_month: Number(genMonth),
        working_days: Number(genWorkingDays) || 26,
      });
      setShowGenRun(false);
      const createdId =
        typeof res.id === "string"
          ? res.id
          : res.run && typeof (res.run as Record<string, unknown>).id === "string"
            ? String((res.run as Record<string, unknown>).id)
            : "";
      if (createdId) {
        setRunDetailLoading(true);
        setSelectedRunId(createdId);
      }
      setSuccess("Monthly payroll run generated in draft state.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to generate payroll run");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRunAction(
    runId: string,
    action: "submit" | "approve" | "lock" | "handoff",
  ) {
    setSubmitting(true);
    setError(null);
    try {
      if (action === "submit") {
        await hrApi.submitPayrollRun(runId);
        setSuccess("Payroll run submitted for Principal/Trustee approval.");
      } else if (action === "approve") {
        await hrApi.approvePayrollRun(runId);
        setSuccess("Payroll run approved.");
      } else if (action === "lock") {
        await hrApi.lockPayrollRun(runId);
        setSuccess("Payroll run locked. Payslips are now immutable.");
      } else {
        await hrApi.emitPayrollAccountingHandoff(runId);
        setSuccess("M12 accounting journal handoff emitted.");
      }
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Failed to ${action} payroll run`);
    } finally {
      setSubmitting(false);
    }
  }

  function openEditSlip(slip: PayrollSlipRecord) {
    setEditingSlip(slip);
    setEditLopDays(String(slip.lop_days ?? 0));
    setEditAdjRs(String(((slip.manual_adjustment_paise ?? 0) / 100).toFixed(2)));
    setEditAdjNote(slip.adjustment_note ?? "");
  }

  async function handleSaveSlip(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSlip || !selectedRunId) return;
    const rawAdj = editAdjRs.trim();
    const isNeg = rawAdj.startsWith("-");
    const parsedAbs = parseRupeesToPaise(isNeg ? rawAdj.slice(1) : rawAdj);
    if (parsedAbs === null) {
      setError("Enter a valid numeric manual adjustment in rupees.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.patchPayrollSlip(selectedRunId, editingSlip.id, {
        lop_days: Number(editLopDays) || 0,
        manual_adjustment_paise: isNeg ? -parsedAbs : parsedAbs,
        adjustment_note: editAdjNote.trim() || null,
      });
      setEditingSlip(null);
      setSuccess("Payslip LOP & adjustment updated.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update payslip");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateStructure(e: React.FormEvent) {
    e.preventDefault();
    const basic = parseRupeesToPaise(structBasicRs);
    const hra = parseRupeesToPaise(structHraRs);
    const da = parseRupeesToPaise(structDaRs);
    const spec = parseRupeesToPaise(structSpecialRs);
    const tds = parseRupeesToPaise(structTdsRs);
    if (!structStaffId || basic === null || hra === null || da === null || spec === null || tds === null) {
      setError("Select a staff member and enter valid rupee amounts.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createSalaryStructure({
        staff_id: structStaffId,
        effective_from: structEffectiveFrom,
        basic_paise: basic,
        hra_paise: hra,
        da_paise: da,
        special_allowance_paise: spec,
        pf_applicable: structPf,
        esic_applicable: structEsic,
        pt_state_code: structPtState.trim().toUpperCase() || "MH",
        tds_monthly_paise: tds,
        bank_ifsc: structBankIfsc.trim() || null,
        bank_account_last4: structBankLast4.trim() || null,
      });
      setShowCreateStruct(false);
      setSuccess("Salary structure saved.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create salary structure");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCreateAdjustment(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseRupeesToPaise(adjAmountRs);
    if (!adjStaffId || amt === null || !adjReason.trim()) {
      setError("Select staff, enter a valid amount, and provide a reason.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await hrApi.createAdjustment({
        staff_id: adjStaffId,
        pay_year: Number(adjYear),
        pay_month: Number(adjMonth),
        adjustment_type: adjType,
        amount_paise: amt,
        reason: adjReason.trim(),
      });
      setShowCreateAdj(false);
      setAdjReason("");
      setSuccess("Payroll adjustment recorded.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record adjustment");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile label="Latest Net Payroll" value={kpis.latestNet} hint={kpis.latestPeriod} tone="navy" />
        <KpiTile label="Total Runs" value={kpis.totalRuns} hint="Historical cycles" tone="gold" />
        <KpiTile label="Pending Approval" value={kpis.pendingRuns} hint="Maker-checker queue" tone="amber" />
        <KpiTile label="Salary Structures" value={kpis.structuresCount} hint="Configured pay scales" tone="emerald" />
      </div>

      <HrCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["runs", `Payroll Runs (${runs.length})`],
                ["structures", `Salary Structures (${structures.length})`],
                ["adjustments", `Adjustments & Bonuses (${adjustments.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "hr-btn-primary" : "hr-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "runs" && directory.canRunPayroll ? (
              <button type="button" onClick={() => setShowGenRun(true)} className="hr-btn-gold">
                + Generate Monthly Run
              </button>
            ) : null}
            {tab === "structures" && directory.canRunPayroll ? (
              <button type="button" onClick={() => setShowCreateStruct(true)} className="hr-btn-gold">
                + New Salary Structure
              </button>
            ) : null}
            {tab === "adjustments" && directory.canRunPayroll ? (
              <button type="button" onClick={() => setShowCreateAdj(true)} className="hr-btn-gold">
                + Add Adjustment
              </button>
            ) : null}
          </div>
        </div>
      </HrCard>

      {tab === "runs" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <HrCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Monthly Payroll Cycles</h2>
            {loading ? (
              <p className="py-6 text-center text-sm text-slate-500">Loading payroll runs...</p>
            ) : runs.length === 0 ? (
              <EmptyState
                title="No payroll runs yet"
                description="Generate a monthly draft run after configuring staff salary structures."
              />
            ) : (
              <div className="space-y-2">
                {runs.map((run) => {
                  const active = run.id === selectedRunId;
                  return (
                    <button
                      key={run.id}
                      type="button"
                      onClick={() => selectRun(run.id)}
                      className={`w-full rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-[#0f1e3c] bg-[#0f1e3c]/5 shadow-sm"
                          : "border-slate-200 bg-white/80 hover:border-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[#0f1e3c]">
                          {MONTH_NAMES[(run.pay_month - 1) % 12] ?? run.pay_month} {run.pay_year}
                        </span>
                        <StatusBadge tone={runStatusTone(run.status)}>
                          {String(run.status).replace("_", " ")}
                        </StatusBadge>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs text-slate-600">
                        <span>{run.employee_count ?? "—"} employees</span>
                        <span className="font-semibold text-slate-900">
                          Net {formatInrFromPaise(run.total_net_paise)}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </HrCard>

          <HrCard className="p-5 lg:col-span-2">
            {!selectedRun ? (
              <EmptyState
                title="Select a payroll run"
                description="Choose a monthly cycle on the left to inspect slips, apply adjustments, approve, lock, export NEFT CSV, or emit M12 accounting handoff."
              />
            ) : (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-lg font-bold text-[#0f1e3c]">
                        {MONTH_NAMES[(selectedRun.pay_month - 1) % 12] ?? selectedRun.pay_month}{" "}
                        {selectedRun.pay_year} Payroll Run
                      </h2>
                      <StatusBadge tone={runStatusTone(selectedRun.status)}>
                        {String(selectedRun.status).replace("_", " ")}
                      </StatusBadge>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      Gross {formatInrFromPaise(selectedRun.total_gross_paise)} · Deductions{" "}
                      {formatInrFromPaise(selectedRun.total_deductions_paise)} · Net{" "}
                      <strong className="text-[#0f1e3c]">
                        {formatInrFromPaise(selectedRun.total_net_paise)}
                      </strong>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {selectedRun.status === "draft" && directory.canRunPayroll ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRunAction(selectedRun.id, "submit")}
                        className="hr-btn-primary text-xs"
                      >
                        Submit for Approval
                      </button>
                    ) : null}
                    {selectedRun.status === "pending_approval" && directory.canApprove ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRunAction(selectedRun.id, "approve")}
                        className="hr-btn-gold text-xs"
                      >
                        Approve Run
                      </button>
                    ) : null}
                    {selectedRun.status === "approved" && directory.canApprove ? (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleRunAction(selectedRun.id, "lock")}
                        className="hr-btn-primary text-xs"
                      >
                        Lock Run
                      </button>
                    ) : null}
                    {(selectedRun.status === "approved" || selectedRun.status === "locked") ? (
                      <>
                        <a
                          href={`/api/v1/payroll/runs/${encodeURIComponent(selectedRun.id)}/bank-csv`}
                          className="hr-btn-ghost text-xs"
                        >
                          Download NEFT CSV
                        </a>
                        {directory.canRunPayroll ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleRunAction(selectedRun.id, "handoff")}
                            className="hr-btn-ghost text-xs"
                          >
                            Emit M12 Accounting Handoff
                          </button>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                </div>

                {runDetailLoading ? (
                  <p className="py-8 text-center text-sm text-slate-500">Loading payslips...</p>
                ) : slips.length === 0 ? (
                  <EmptyState
                    title="No slips in this run"
                    description="Ensure active staff have configured salary structures before generating a payroll run."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="hr-table">
                      <thead>
                        <tr>
                          <th>Employee</th>
                          <th>Gross</th>
                          <th>Statutory & LOP</th>
                          <th>Adj.</th>
                          <th>Net Pay</th>
                          <th className="text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {slips.map((slip) => {
                          const member = staffMap.get(slip.staff_id);
                          const displayName = slip.staff_name ?? member?.full_name ?? slip.staff_id.slice(0, 8);
                          const displayCode = slip.employee_code ?? member?.employee_code ?? "";
                          return (
                            <tr key={slip.id}>
                              <td>
                                <div className="font-semibold text-slate-900">{displayName}</div>
                                <div className="font-mono text-xs text-slate-500">{displayCode}</div>
                              </td>
                              <td>{formatInrFromPaise(slip.gross_paise)}</td>
                              <td className="text-xs text-slate-600">
                                {formatInrFromPaise(slip.total_deductions_paise)}
                                {slip.lop_days ? ` (LOP ${slip.lop_days}d)` : ""}
                              </td>
                              <td className="text-xs">
                                {formatInrFromPaise(slip.manual_adjustment_paise)}
                              </td>
                              <td className="font-bold text-[#0f1e3c]">
                                {formatInrFromPaise(slip.net_paise)}
                              </td>
                              <td className="text-right">
                                <div className="inline-flex gap-1.5">
                                  {selectedRun.status === "draft" && directory.canRunPayroll ? (
                                    <button
                                      type="button"
                                      onClick={() => openEditSlip(slip)}
                                      className="hr-btn-ghost px-2 py-1 text-xs"
                                    >
                                      Edit LOP/Adj
                                    </button>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() => setPrintingSlip(slip)}
                                    className="hr-btn-primary px-2 py-1 text-xs"
                                  >
                                    Payslip
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </HrCard>
        </div>
      ) : null}

      {tab === "structures" ? (
        <HrCard className="p-5">
          {structures.length === 0 ? (
            <EmptyState
              title="No salary structures configured"
              description="Assign Basic, HRA, DA, Special Allowance, PF/ESIC/PT, and TDS per employee."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Effective</th>
                    <th>Basic / HRA / DA / Special</th>
                    <th>Statutory</th>
                    <th>Monthly TDS</th>
                    <th>Gross</th>
                  </tr>
                </thead>
                <tbody>
                  {structures.map((st) => {
                    const member = staffMap.get(st.staff_id);
                    const calc = computeGrossAndNetPaise({
                      basic_paise: st.basic_paise,
                      hra_paise: st.hra_paise,
                      da_paise: st.da_paise,
                      special_allowance_paise: st.special_allowance_paise,
                      tds_paise: st.tds_monthly_paise,
                    });
                    return (
                      <tr key={st.id}>
                        <td>
                          <div className="font-semibold text-slate-900">
                            {member ? member.full_name : st.staff_id.slice(0, 8)}
                          </div>
                          <div className="font-mono text-xs text-slate-500">
                            {member?.employee_code ?? ""}
                          </div>
                        </td>
                        <td>{st.effective_from}</td>
                        <td className="text-xs text-slate-700">
                          {formatInrFromPaise(st.basic_paise)} / {formatInrFromPaise(st.hra_paise)} /{" "}
                          {formatInrFromPaise(st.da_paise)} / {formatInrFromPaise(st.special_allowance_paise)}
                        </td>
                        <td className="text-xs">
                          <span className="font-semibold">{st.pf_applicable ? "PF" : "No PF"}</span> ·{" "}
                          <span>{st.esic_applicable ? "ESIC" : "No ESIC"}</span> · PT {st.pt_state_code}
                        </td>
                        <td>{formatInrFromPaise(st.tds_monthly_paise)}</td>
                        <td className="font-bold text-[#0f1e3c]">{formatInrFromPaise(calc.grossPaise)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {tab === "adjustments" ? (
        <HrCard className="p-5">
          {adjustments.length === 0 ? (
            <EmptyState
              title="No payroll adjustments recorded"
              description="Add bonuses, incentives, overtime, arrears, or deductions for upcoming payroll cycles."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="hr-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Period</th>
                    <th>Type</th>
                    <th>Amount</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {adjustments.map((adj) => {
                    const member = staffMap.get(adj.staff_id);
                    return (
                      <tr key={adj.id}>
                        <td className="font-semibold text-slate-900">
                          {member ? `${member.full_name} (${member.employee_code})` : adj.staff_id.slice(0, 8)}
                        </td>
                        <td>
                          {MONTH_NAMES[(adj.pay_month - 1) % 12] ?? adj.pay_month} {adj.pay_year}
                        </td>
                        <td>
                          <StatusBadge tone={adj.adjustment_type === "deduction" ? "rose" : "emerald"}>
                            {adj.adjustment_type.replace("_", " ")}
                          </StatusBadge>
                        </td>
                        <td className="font-bold text-[#0f1e3c]">
                          {formatInrFromPaise(adj.amount_paise)}
                        </td>
                        <td className="text-xs text-slate-600">{adj.reason}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </HrCard>
      ) : null}

      {/* Generate Monthly Payroll Run Modal */}
      <ModalDialog
        open={showGenRun}
        title="Generate Monthly Payroll Run"
        subtitle="Creates a draft payroll run for review before maker-checker submission and approval."
        onClose={() => setShowGenRun(false)}
      >
        <form onSubmit={handleGenerateRun} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Academic Session *</label>
              <select
                className="hr-select"
                value={genSessionId}
                onChange={(e) => setGenSessionId(e.target.value)}
                required
              >
                {directory.sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} {s.is_current ? "(Current)" : ""}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Pay Month</label>
              <select
                className="hr-select"
                value={genMonth}
                onChange={(e) => setGenMonth(e.target.value)}
              >
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={String(idx + 1)}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Pay Year</label>
              <input
                type="number"
                className="hr-input"
                value={genYear}
                onChange={(e) => setGenYear(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Working Days in Month</label>
              <input
                type="number"
                min={1}
                max={31}
                className="hr-input"
                value={genWorkingDays}
                onChange={(e) => setGenWorkingDays(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowGenRun(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              {submitting ? "Generating..." : "Generate Draft Run"}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Edit Slip LOP / Manual Adjustment Modal */}
      <ModalDialog
        open={Boolean(editingSlip)}
        title="Adjust Draft Payslip"
        subtitle="Update Loss of Pay (LOP) days or one-time manual adjustment before submitting the run."
        onClose={() => setEditingSlip(null)}
      >
        <form onSubmit={handleSaveSlip} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">LOP Days</label>
              <input
                type="number"
                step="0.5"
                min={0}
                className="hr-input"
                value={editLopDays}
                onChange={(e) => setEditLopDays(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Manual Adjustment (INR, negative for deduction)
              </label>
              <input
                className="hr-input"
                value={editAdjRs}
                onChange={(e) => setEditAdjRs(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Adjustment Note</label>
              <input
                className="hr-input"
                placeholder="Reason for manual LOP or adjustment"
                value={editAdjNote}
                onChange={(e) => setEditAdjNote(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditingSlip(null)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Save Slip Adjustment
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Printable Payslip Modal */}
      <ModalDialog
        open={Boolean(printingSlip)}
        title="Employee Payslip"
        subtitle="Use Print / Save PDF for official distribution."
        onClose={() => setPrintingSlip(null)}
      >
        {printingSlip ? (
          <div className="space-y-4">
            <div className="hr-payslip-sheet space-y-4">
              <div className="flex items-start justify-between border-b border-slate-200 pb-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-[#9c7216]">
                    {directory.tenantName}
                  </p>
                  <h3 className="text-lg font-extrabold text-[#0f1e3c]">Salary Payslip</h3>
                </div>
                <div className="text-right text-xs text-slate-600">
                  <p className="font-bold text-[#0f1e3c]">
                    {selectedRun
                      ? `${MONTH_NAMES[(selectedRun.pay_month - 1) % 12] ?? selectedRun.pay_month} ${selectedRun.pay_year}`
                      : "Payroll Cycle"}
                  </p>
                  <p>
                    {printingSlip.staff_name ?? staffMap.get(printingSlip.staff_id)?.full_name ?? "Employee"} (
                    {printingSlip.employee_code ?? staffMap.get(printingSlip.staff_id)?.employee_code ?? "—"})
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Earnings
                  </h4>
                  <dl className="space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <dt>Basic Pay</dt>
                      <dd className="font-medium">{formatInrFromPaise(printingSlip.basic_paise)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>HRA</dt>
                      <dd className="font-medium">{formatInrFromPaise(printingSlip.hra_paise)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>DA</dt>
                      <dd className="font-medium">{formatInrFromPaise(printingSlip.da_paise)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Special Allowance</dt>
                      <dd className="font-medium">
                        {formatInrFromPaise(printingSlip.special_allowance_paise)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-[#0f1e3c]">
                      <dt>Gross Earnings</dt>
                      <dd>{formatInrFromPaise(printingSlip.gross_paise)}</dd>
                    </div>
                  </dl>
                </div>

                <div>
                  <h4 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Deductions
                  </h4>
                  <dl className="space-y-1.5 text-sm">
                    <div className="flex justify-between">
                      <dt>EPF (Employee)</dt>
                      <dd className="font-medium">{formatInrFromPaise(printingSlip.pf_employee_paise)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>ESIC (Employee)</dt>
                      <dd className="font-medium">
                        {formatInrFromPaise(printingSlip.esic_employee_paise)}
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>Professional Tax (PT)</dt>
                      <dd className="font-medium">{formatInrFromPaise(printingSlip.pt_paise)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>TDS</dt>
                      <dd className="font-medium">{formatInrFromPaise(printingSlip.tds_paise)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt>LOP Deduction ({printingSlip.lop_days ?? 0}d)</dt>
                      <dd className="font-medium">
                        {formatInrFromPaise(printingSlip.lop_deduction_paise)}
                      </dd>
                    </div>
                    <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-rose-700">
                      <dt>Total Deductions</dt>
                      <dd>{formatInrFromPaise(printingSlip.total_deductions_paise)}</dd>
                    </div>
                  </dl>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-xl bg-[#0f1e3c] px-4 py-3 text-white">
                <div>
                  <p className="text-xs uppercase tracking-wider text-slate-300">Net Payable</p>
                  {printingSlip.adjustment_note ? (
                    <p className="text-xs text-amber-200">Note: {printingSlip.adjustment_note}</p>
                  ) : null}
                </div>
                <p className="text-xl font-extrabold">{formatInrFromPaise(printingSlip.net_paise)}</p>
              </div>
            </div>

            <div className="hr-no-print flex justify-end gap-2">
              <button type="button" onClick={() => setPrintingSlip(null)} className="hr-btn-ghost">
                Close
              </button>
              <button type="button" onClick={() => window.print()} className="hr-btn-primary">
                Print / Save PDF
              </button>
            </div>
          </div>
        ) : null}
      </ModalDialog>

      {/* Create Salary Structure Modal */}
      <ModalDialog
        open={showCreateStruct}
        title="Configure Employee Salary Structure"
        subtitle="Enter monthly rupee amounts; values are stored in integer paise on the server."
        onClose={() => setShowCreateStruct(false)}
      >
        <form onSubmit={handleCreateStructure} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Employee *</label>
              <select
                className="hr-select"
                value={structStaffId}
                onChange={(e) => setStructStaffId(e.target.value)}
                required
              >
                <option value="">Select staff...</option>
                {activeStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Effective From *</label>
              <input
                type="date"
                className="hr-input"
                value={structEffectiveFrom}
                onChange={(e) => setStructEffectiveFrom(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Basic (INR)</label>
              <input className="hr-input" value={structBasicRs} onChange={(e) => setStructBasicRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">HRA (INR)</label>
              <input className="hr-input" value={structHraRs} onChange={(e) => setStructHraRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">DA (INR)</label>
              <input className="hr-input" value={structDaRs} onChange={(e) => setStructDaRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Special Allowance (INR)</label>
              <input
                className="hr-input"
                value={structSpecialRs}
                onChange={(e) => setStructSpecialRs(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">PT State Code</label>
              <input
                className="hr-input"
                maxLength={4}
                value={structPtState}
                onChange={(e) => setStructPtState(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Monthly TDS (INR)</label>
              <input className="hr-input" value={structTdsRs} onChange={(e) => setStructTdsRs(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Bank IFSC</label>
              <input
                className="hr-input"
                placeholder="HDFC0000123"
                value={structBankIfsc}
                onChange={(e) => setStructBankIfsc(e.target.value)}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Bank Account Last 4</label>
              <input
                className="hr-input"
                maxLength={4}
                placeholder="4321"
                value={structBankLast4}
                onChange={(e) => setStructBankLast4(e.target.value)}
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input type="checkbox" checked={structPf} onChange={(e) => setStructPf(e.target.checked)} />
                EPF Applicable
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={structEsic}
                  onChange={(e) => setStructEsic(e.target.checked)}
                />
                ESIC Applicable
              </label>
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-semibold text-[#0f1e3c]">
            Preview Monthly Gross: {formatInrFromPaise(structPreview.grossPaise)} (Before PF/ESIC/PT computation)
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateStruct(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Save Structure
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Create Adjustment Modal */}
      <ModalDialog
        open={showCreateAdj}
        title="Add Payroll Adjustment"
        subtitle="Record a bonus, incentive, overtime, arrear, revision difference, or deduction."
        onClose={() => setShowCreateAdj(false)}
      >
        <form onSubmit={handleCreateAdjustment} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Employee *</label>
              <select
                className="hr-select"
                value={adjStaffId}
                onChange={(e) => setAdjStaffId(e.target.value)}
                required
              >
                <option value="">Select staff...</option>
                {activeStaff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name} ({s.employee_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Pay Month</label>
              <select className="hr-select" value={adjMonth} onChange={(e) => setAdjMonth(e.target.value)}>
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={String(idx + 1)}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Pay Year</label>
              <input type="number" className="hr-input" value={adjYear} onChange={(e) => setAdjYear(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Adjustment Type</label>
              <select
                className="hr-select"
                value={adjType}
                onChange={(e) => setAdjType(e.target.value as typeof adjType)}
              >
                <option value="bonus">Bonus</option>
                <option value="incentive">Incentive</option>
                <option value="overtime">Overtime</option>
                <option value="arrear">Arrear</option>
                <option value="revision_diff">Salary Revision Diff</option>
                <option value="deduction">Deduction</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Amount (INR) *</label>
              <input
                className="hr-input"
                value={adjAmountRs}
                onChange={(e) => setAdjAmountRs(e.target.value)}
                required
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Reason *</label>
              <input
                className="hr-input"
                placeholder="e.g. Board exam invigilation honorarium"
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCreateAdj(false)} className="hr-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="hr-btn-primary">
              Save Adjustment
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
