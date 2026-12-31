"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FeesDirectory } from "../_lib/directory";
import {
  computeInstallmentSumCheck,
  splitQuarterly,
  feesApi,
  formatInrFromPaise,
  parseRupeesToPaise,
  type FeeHead,
  type FeeHeadCategory,
  type FeeStructure,
} from "../_lib/api";
import {
  EmptyState,
  FeeCard,
  InlineBanner,
  ModalDialog,
  StatusBadge,
} from "../_components/FeesUI";



export function StructuresConsole({ directory }: { directory: FeesDirectory }) {
  const [heads, setHeads] = useState<FeeHead[]>([]);
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Create Head form
  const [headCode, setHeadCode] = useState("tuition_fee");
  const [headName, setHeadName] = useState("Tuition Fee");
  const [headCategory, setHeadCategory] = useState<FeeHeadCategory>("tuition");
  const [headRefundable, setHeadRefundable] = useState(false);

  // Create Structure modal
  const [structOpen, setStructOpen] = useState(false);
  const [structName, setStructName] = useState("Class 10 Annual Fee 2026-27");
  const [academicYear, setAcademicYear] = useState("2026-27");
  const [structClassId, setStructClassId] = useState(directory.classes[0]?.id ?? "");
  const [compHeadCode, setCompHeadCode] = useState("tuition_fee");
  const [compLabel, setCompLabel] = useState("Annual Tuition");
  const [compRupees, setCompRupees] = useState("48000");
  const [lateFeeType, setLateFeeType] = useState<"none" | "flat" | "per_day">("flat");
  const [lateFeeRupees, setLateFeeRupees] = useState("250");
  const [graceDays, setGraceDays] = useState("5");

  // Installment Planner
  const [instStructId, setInstStructId] = useState("");
  const [instRows, setInstRows] = useState<
    Array<{ installment_no: number; label: string; due_date: string; rupees: string }>
  >([
    { installment_no: 1, label: "Q1 (Apr–Jun)", due_date: "2026-04-15", rupees: "12000" },
    { installment_no: 2, label: "Q2 (Jul–Sep)", due_date: "2026-07-15", rupees: "12000" },
    { installment_no: 3, label: "Q3 (Oct–Dec)", due_date: "2026-10-15", rupees: "12000" },
    { installment_no: 4, label: "Q4 (Jan–Mar)", due_date: "2027-01-15", rupees: "12000" },
  ]);

  // Assignment & Demand Generation
  const [assignStructId, setAssignStructId] = useState("");
  const [assignScope, setAssignScope] = useState<"class" | "campus" | "student">("class");
  const [assignClassId, setAssignClassId] = useState(directory.classes[0]?.id ?? "");
  const [assignStudentId, setAssignStudentId] = useState(directory.students[0]?.id ?? "");

  const [demandStructId, setDemandStructId] = useState("");
  const [demandClassId, setDemandClassId] = useState(directory.classes[0]?.id ?? "");
  const [demandPeriod, setDemandPeriod] = useState("Q1 2026-27");
  const [demandDueDate, setDemandDueDate] = useState("2026-04-15");

  const loadData = useCallback(async () => {
    const [hRes, sRes] = await Promise.allSettled([
      feesApi.listHeads(),
      feesApi.listStructures(),
    ]);
    if (hRes.status === "fulfilled") setHeads(hRes.value.items ?? []);
    if (sRes.status === "fulfilled") {
      const list = sRes.value.items ?? [];
      setStructures(list);
      const firstId = list[0]?.id ?? "";
      setInstStructId((prev) => prev || firstId);
      setAssignStructId((prev) => prev || firstId);
      setDemandStructId((prev) => prev || firstId);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.allSettled([feesApi.listHeads(), feesApi.listStructures()]).then(([hRes, sRes]) => {
      if (!active) return;
      if (hRes.status === "fulfilled") setHeads(hRes.value.items ?? []);
      if (sRes.status === "fulfilled") {
        const list = sRes.value.items ?? [];
        setStructures(list);
        const firstId = list[0]?.id ?? "";
        setInstStructId(firstId);
        if (list[0]) setInstRows(splitQuarterly(list[0].total_paise));
        setAssignStructId(firstId);
        setDemandStructId(firstId);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const selectedInstStruct = useMemo(
    () => structures.find((s) => s.id === instStructId) ?? null,
    [structures, instStructId],
  );

  const installmentCheck = useMemo(() => {
    if (!selectedInstStruct) return null;
    const normalized = instRows.map((r) => ({
      amount_paise: parseRupeesToPaise(r.rupees) ?? 0,
      due_date: r.due_date,
    }));
    return computeInstallmentSumCheck(selectedInstStruct.total_paise, normalized);
  }, [selectedInstStruct, instRows]);

  const handleCreateHead = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey("head");
    setBanner(null);
    try {
      await feesApi.createHead({
        code: headCode.trim().toLowerCase(),
        name: headName.trim(),
        category: headCategory,
        is_tax_exempt: true,
        is_refundable: headRefundable,
      });
      setBanner({ tone: "success", message: `Fee head "${headName}" created.` });
      await loadData();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create fee head.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCreateStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    const amtPaise = parseRupeesToPaise(compRupees);
    if (!amtPaise || amtPaise <= 0) {
      setBanner({ tone: "warning", message: "Enter a valid component amount in INR." });
      return;
    }
    const latePaise = parseRupeesToPaise(lateFeeRupees) ?? 0;
    const lateRule: FeeStructure["late_fee_rule"] =
      lateFeeType === "none"
        ? { type: "none" }
        : lateFeeType === "flat"
          ? { type: "flat", amount_paise: Math.max(latePaise, 100), grace_days: Number(graceDays) || 0 }
          : {
              type: "per_day",
              amount_paise: Math.max(latePaise, 100),
              grace_days: Number(graceDays) || 0,
            };

    setBusyKey("struct");
    setBanner(null);
    try {
      const cls = directory.classes.find((c) => c.id === structClassId);
      await feesApi.createStructure({
        name: structName.trim(),
        academic_year: academicYear.trim(),
        class_id: structClassId || undefined,
        class_label: cls?.name,
        academic_session_id: directory.defaultSessionId || undefined,
        components: [
          {
            head_code: compHeadCode.trim().toLowerCase(),
            label: compLabel.trim(),
            amount_paise: amtPaise,
          },
        ],
        late_fee_rule: lateRule,
      });
      setStructOpen(false);
      setBanner({ tone: "success", message: `Fee structure "${structName}" created.` });
      await loadData();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create fee structure.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveInstallments = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!instStructId || !installmentCheck?.valid) {
      setBanner({
        tone: "warning",
        message: installmentCheck?.error ?? "Select a structure and balance installment totals.",
      });
      return;
    }
    setBusyKey("installments");
    setBanner(null);
    try {
      await feesApi.setInstallments({
        fee_structure_id: instStructId,
        installments: instRows.map((r) => ({
          installment_no: r.installment_no,
          label: r.label.trim(),
          due_date: r.due_date,
          amount_paise: parseRupeesToPaise(r.rupees) ?? 0,
        })),
      });
      setBanner({ tone: "success", message: "Installment schedule saved to fee structure." });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to save installment schedule.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleAssignStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignStructId || !directory.defaultSessionId) {
      setBanner({ tone: "warning", message: "Select a fee structure and active session." });
      return;
    }
    setBusyKey("assign");
    setBanner(null);
    try {
      await feesApi.createAssignment({
        fee_structure_id: assignStructId,
        academic_session_id: directory.defaultSessionId,
        scope: assignScope,
        class_id: assignScope === "class" ? assignClassId : undefined,
        student_id: assignScope === "student" ? assignStudentId : undefined,
      });
      setBanner({ tone: "success", message: `Fee structure assigned (${assignScope} scope).` });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to assign fee structure.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleGenerateDemands = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetStudents = directory.students
      .filter((s) => !demandClassId || s.class_id === demandClassId)
      .map((s) => s.id);
    if (!demandStructId || targetStudents.length === 0) {
      setBanner({
        tone: "warning",
        message: "Select a fee structure and a class with active students.",
      });
      return;
    }
    setBusyKey("demands");
    setBanner(null);
    try {
      await feesApi.generateDemands({
        fee_structure_id: demandStructId,
        student_ids: targetStudents.slice(0, 500),
        period_label: demandPeriod.trim(),
        due_date: demandDueDate,
        academic_session_id: directory.defaultSessionId || undefined,
        class_id: demandClassId || undefined,
      });
      setBanner({
        tone: "success",
        message: `Generated demand invoices for ${Math.min(targetStudents.length, 500)} student(s).`,
      });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to generate fee demands.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      {/* Fee Structures & Heads */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <FeeCard className="p-5 lg:col-span-5">
          <h2 className="mb-1 text-base font-bold text-[#0f1e3c]">Fee Heads & Categories</h2>
          <p className="mb-4 text-xs text-slate-600">
            Configure tuition, lab, exam, transport reference, and library heads.
          </p>
          <form onSubmit={handleCreateHead} className="mb-4 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <input
                aria-label="Fee head code"
                className="fee-input font-mono text-xs"
                placeholder="code (snake_case)"
                value={headCode}
                onChange={(e) => setHeadCode(e.target.value)}
                required
              />
              <input
                aria-label="Fee head name"
                className="fee-input text-xs"
                placeholder="Display Name"
                value={headName}
                onChange={(e) => setHeadName(e.target.value)}
                required
              />
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <select
                aria-label="Fee head category"
                className="fee-select !w-auto flex-1 text-xs"
                value={headCategory}
                onChange={(e) => setHeadCategory(e.target.value as FeeHeadCategory)}
              >
                <option value="tuition">Tuition</option>
                <option value="admission">Admission</option>
                <option value="exam">Exam</option>
                <option value="lab">Lab</option>
                <option value="library">Library</option>
                <option value="transport_ref">Transport (M15)</option>
                <option value="development">Development</option>
                <option value="custom">Custom</option>
              </select>
              <label className="flex items-center gap-1.5 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={headRefundable}
                  onChange={(e) => setHeadRefundable(e.target.checked)}
                />
                Refundable
              </label>
              <button
                type="submit"
                disabled={!directory.canCollect || busyKey !== null}
                className="fee-btn-primary !py-1.5 text-xs"
              >
                + Add Head
              </button>
            </div>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {heads.length === 0 ? (
              <span className="text-xs text-slate-500">No fee heads configured yet.</span>
            ) : (
              heads.map((h) => (
                <StatusBadge key={h.id} tone="navy">
                  {h.name} ({h.category})
                </StatusBadge>
              ))
            )}
          </div>
        </FeeCard>

        <FeeCard className="p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">Class-wise Fee Structures</h2>
              <p className="text-xs text-slate-600">
                Component breakdowns, late-fee rules, and sibling discounts
              </p>
            </div>
            <button
              type="button"
              disabled={!directory.canCollect}
              onClick={() => setStructOpen(true)}
              className="fee-btn-primary"
            >
              + New Structure
            </button>
          </div>
          {structures.length === 0 ? (
            <EmptyState
              title="No fee structures created"
              description="Define an academic year fee structure before assigning installments or generating demand invoices."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fee-table">
                <thead>
                  <tr>
                    <th>Structure</th>
                    <th>Year</th>
                    <th>Total (INR)</th>
                    <th>Late Fee</th>
                  </tr>
                </thead>
                <tbody>
                  {structures.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div className="font-semibold text-[#0f1e3c]">{s.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.class_label || "All Classes"} · {s.components.length} component(s)
                        </div>
                      </td>
                      <td className="font-mono text-xs">{s.academic_year}</td>
                      <td className="font-mono font-bold text-[#0f1e3c]">
                        {formatInrFromPaise(s.total_paise)}
                      </td>
                      <td className="text-xs text-slate-600 capitalize">
                        {s.late_fee_rule?.type === "none"
                          ? "None"
                          : `${s.late_fee_rule.type.replace("_", " ")} (${formatInrFromPaise(
                              s.late_fee_rule.amount_paise,
                            )})`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FeeCard>
      </div>

      {/* Installment Schedule + Bulk Assignment & Demand Generation */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <FeeCard className="p-5">
          <h3 className="mb-1 text-base font-bold text-[#0f1e3c]">Installment Schedule Planner</h3>
          <p className="mb-3 text-xs text-slate-600">
            Split a fee structure into quarterly/monthly installments matching the exact structure
            total.
          </p>
          <form onSubmit={handleSaveInstallments} className="space-y-3">
            <select
              aria-label="Structure for installments"
              className="fee-select"
              value={instStructId}
              onChange={(e) => {
                setInstStructId(e.target.value);
                const picked = structures.find((x) => x.id === e.target.value);
                if (picked) setInstRows(splitQuarterly(picked.total_paise));
              }}
            >
              {structures.length === 0 ? <option value="">No structures</option> : null}
              {structures.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({formatInrFromPaise(s.total_paise)})
                </option>
              ))}
            </select>

            <div className="space-y-2">
              {instRows.map((row, idx) => (
                <div key={row.installment_no} className="grid grid-cols-3 gap-2">
                  <input
                    aria-label={`Installment ${idx + 1} label`}
                    className="fee-input !py-1.5 text-xs"
                    value={row.label}
                    onChange={(e) =>
                      setInstRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, label: e.target.value } : r)),
                      )
                    }
                  />
                  <input
                    aria-label={`Installment ${idx + 1} due date`}
                    type="date"
                    className="fee-input !py-1.5 text-xs"
                    value={row.due_date}
                    onChange={(e) =>
                      setInstRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, due_date: e.target.value } : r)),
                      )
                    }
                  />
                  <input
                    aria-label={`Installment ${idx + 1} amount`}
                    className="fee-input !py-1.5 font-mono text-xs"
                    value={row.rupees}
                    onChange={(e) =>
                      setInstRows((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, rupees: e.target.value } : r)),
                      )
                    }
                  />
                </div>
              ))}
            </div>

            {installmentCheck ? (
              <p
                className={`text-xs font-semibold ${
                  installmentCheck.valid ? "text-emerald-700" : "text-amber-700"
                }`}
              >
                {installmentCheck.valid
                  ? `Balanced: ${formatInrFromPaise(installmentCheck.sumPaise)}`
                  : installmentCheck.error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={!directory.canCollect || !instStructId || busyKey !== null}
              className="fee-btn-primary"
            >
              Save Installment Schedule
            </button>
          </form>
        </FeeCard>

        <div className="space-y-5">
          <FeeCard className="p-5">
            <h3 className="mb-2 text-base font-bold text-[#0f1e3c]">
              Assign Fee Structure (Class / Campus / Student)
            </h3>
            <form onSubmit={handleAssignStructure} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Structure to assign"
                  className="fee-select text-xs"
                  value={assignStructId}
                  onChange={(e) => setAssignStructId(e.target.value)}
                >
                  {structures.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Assignment scope"
                  className="fee-select text-xs"
                  value={assignScope}
                  onChange={(e) => setAssignScope(e.target.value as typeof assignScope)}
                >
                  <option value="class">Class Scope</option>
                  <option value="campus">Campus Scope</option>
                  <option value="student">Single Student</option>
                </select>
              </div>
              {assignScope === "class" && (
                <select
                  aria-label="Target class"
                  className="fee-select text-xs"
                  value={assignClassId}
                  onChange={(e) => setAssignClassId(e.target.value)}
                >
                  {directory.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
              {assignScope === "student" && (
                <select
                  aria-label="Target student"
                  className="fee-select text-xs"
                  value={assignStudentId}
                  onChange={(e) => setAssignStudentId(e.target.value)}
                >
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="submit"
                disabled={!directory.canCollect || !assignStructId || busyKey !== null}
                className="fee-btn-primary"
              >
                Assign Structure
              </button>
            </form>
          </FeeCard>

          <FeeCard className="p-5">
            <h3 className="mb-2 text-base font-bold text-[#0f1e3c]">
              Bulk Demand / Invoice Generation
            </h3>
            <form onSubmit={handleGenerateDemands} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Demand structure"
                  className="fee-select text-xs"
                  value={demandStructId}
                  onChange={(e) => setDemandStructId(e.target.value)}
                >
                  {structures.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Demand class"
                  className="fee-select text-xs"
                  value={demandClassId}
                  onChange={(e) => setDemandClassId(e.target.value)}
                >
                  <option value="">All Classes</option>
                  {directory.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  aria-label="Period label"
                  className="fee-input text-xs"
                  placeholder="Period (e.g. Q1 2026-27)"
                  value={demandPeriod}
                  onChange={(e) => setDemandPeriod(e.target.value)}
                  required
                />
                <input
                  aria-label="Due date"
                  type="date"
                  className="fee-input text-xs"
                  value={demandDueDate}
                  onChange={(e) => setDemandDueDate(e.target.value)}
                  required
                />
              </div>
              <button
                type="submit"
                disabled={!directory.canCollect || !demandStructId || busyKey !== null}
                className="fee-btn-gold"
              >
                Generate Demand Invoices
              </button>
            </form>
          </FeeCard>
        </div>
      </div>

      {/* Create Structure Modal */}
      <ModalDialog
        open={structOpen}
        title="Create Fee Structure"
        subtitle="Define annual/term fee components and late-fee rules in INR."
        onClose={() => setStructOpen(false)}
      >
        <form onSubmit={handleCreateStructure} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="st-name" className="mb-1 block text-xs font-semibold text-slate-600">
                Structure Name
              </label>
              <input
                id="st-name"
                className="fee-input"
                value={structName}
                onChange={(e) => setStructName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="st-yr" className="mb-1 block text-xs font-semibold text-slate-600">
                Academic Year
              </label>
              <input
                id="st-yr"
                className="fee-input font-mono"
                value={academicYear}
                onChange={(e) => setAcademicYear(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="st-cls" className="mb-1 block text-xs font-semibold text-slate-600">
                Class
              </label>
              <select
                id="st-cls"
                className="fee-select"
                value={structClassId}
                onChange={(e) => setStructClassId(e.target.value)}
              >
                {directory.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="st-amt" className="mb-1 block text-xs font-semibold text-slate-600">
                Primary Component Amount (INR ₹)
              </label>
              <input
                id="st-amt"
                className="fee-input font-mono"
                value={compRupees}
                onChange={(e) => setCompRupees(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="st-hcode" className="mb-1 block text-xs font-semibold text-slate-600">
                Head Code
              </label>
              <input
                id="st-hcode"
                className="fee-input font-mono"
                value={compHeadCode}
                onChange={(e) => setCompHeadCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="st-hlabel" className="mb-1 block text-xs font-semibold text-slate-600">
                Component Label
              </label>
              <input
                id="st-hlabel"
                className="fee-input"
                value={compLabel}
                onChange={(e) => setCompLabel(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="st-late" className="mb-1 block text-xs font-semibold text-slate-600">
                Late Fee Policy
              </label>
              <select
                id="st-late"
                className="fee-select"
                value={lateFeeType}
                onChange={(e) => setLateFeeType(e.target.value as typeof lateFeeType)}
              >
                <option value="none">None</option>
                <option value="flat">Flat Penalty</option>
                <option value="per_day">Per-Day Penalty</option>
              </select>
            </div>
            {lateFeeType !== "none" && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="st-lamt" className="mb-1 block text-xs font-semibold text-slate-600">
                    Penalty (₹)
                  </label>
                  <input
                    id="st-lamt"
                    className="fee-input font-mono"
                    value={lateFeeRupees}
                    onChange={(e) => setLateFeeRupees(e.target.value)}
                  />
                </div>
                <div>
                  <label htmlFor="st-grace" className="mb-1 block text-xs font-semibold text-slate-600">
                    Grace Days
                  </label>
                  <input
                    id="st-grace"
                    type="number"
                    className="fee-input"
                    value={graceDays}
                    onChange={(e) => setGraceDays(e.target.value)}
                  />
                </div>
              </div>
            )}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setStructOpen(false)} className="fee-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={busyKey !== null} className="fee-btn-primary">
              Create Structure
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
