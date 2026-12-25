"use client";

import { useCallback, useEffect, useState } from "react";
import type { ResultsDirectory } from "../_lib/directory";
import {
  resultsApi,
  validateGradingBands,
  type PolicyGradingBand,
  type ResultPolicyVersion,
  type RoundingMode,
} from "../_lib/api";
import {
  EmptyState,
  InlineBanner,
  ModalDialog,
  ResultCard,
  StatusBadge,
} from "../_components/ResultsUI";

const CBSE_PRESET_BANDS: PolicyGradingBand[] = [
  { grade: "A1", min_pct: 91, max_pct: 100, grade_point: 10, description: "Outstanding" },
  { grade: "A2", min_pct: 81, max_pct: 90.99, grade_point: 9, description: "Excellent" },
  { grade: "B1", min_pct: 71, max_pct: 80.99, grade_point: 8, description: "Very Good" },
  { grade: "B2", min_pct: 61, max_pct: 70.99, grade_point: 7, description: "Good" },
  { grade: "C1", min_pct: 51, max_pct: 60.99, grade_point: 6, description: "Above Average" },
  { grade: "C2", min_pct: 41, max_pct: 50.99, grade_point: 5, description: "Average" },
  { grade: "D", min_pct: 33, max_pct: 40.99, grade_point: 4, description: "Pass" },
  { grade: "E", min_pct: 0, max_pct: 32.99, grade_point: 0, description: "Essential Repeat" },
];

export function PoliciesConsole({ directory }: { directory: ResultsDirectory }) {
  const [policies, setPolicies] = useState<ResultPolicyVersion[]>([]);
  const [createOpen, setCreateOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Create policy form state
  const [policyCode, setPolicyCode] = useState("cbse_standard_2026");
  const [name, setName] = useState("CBSE 9-Point Grading Scale");
  const [roundingMode, setRoundingMode] = useState<RoundingMode>("half_up");
  const [precisionDigits, setPrecisionDigits] = useState(2);
  const [passPct, setPassPct] = useState("33");
  const [subjectMinPassPct, setSubjectMinPassPct] = useState("33");
  const [maxCompartments, setMaxCompartments] = useState("2");
  const [attendanceMinPct, setAttendanceMinPct] = useState("75");
  const [makerChecker, setMakerChecker] = useState(true);
  const [bands, setBands] = useState<PolicyGradingBand[]>(CBSE_PRESET_BANDS);

  const loadPolicies = useCallback(async () => {
    try {
      const res = await resultsApi.listPolicies();
      setPolicies(res.items ?? []);
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to load grading policies.",
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    resultsApi
      .listPolicies()
      .then((res) => {
        if (!active) return;
        setPolicies(res.items ?? []);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load grading policies.",
        });
      });
    return () => {
      active = false;
    };
  }, []);

  const handleCreatePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateGradingBands(bands);
    if (!check.valid) {
      setBanner({ tone: "error", message: check.errors.join(" ") });
      return;
    }
    setBusyId("create");
    setBanner(null);
    try {
      await resultsApi.createPolicy({
        policy_code: policyCode.trim().toLowerCase(),
        name: name.trim(),
        grading_bands_json: bands,
        component_weights_json: [],
        rounding_mode: roundingMode,
        precision_digits: precisionDigits,
        pass_percentage: passPct.trim() === "" ? null : Number(passPct),
        subject_min_pass_pct:
          subjectMinPassPct.trim() === "" ? null : Number(subjectMinPassPct),
        max_compartment_subjects: Number(maxCompartments) || 0,
        require_attendance_min_pct:
          attendanceMinPct.trim() === "" ? null : Number(attendanceMinPct),
        exclude_exempt_from_total: true,
        requires_maker_checker: makerChecker,
      });
      setCreateOpen(false);
      setBanner({
        tone: "success",
        message: "New grading policy version created in draft status. Principal approval required before use.",
      });
      await loadPolicies();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to create policy version.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleApprovePolicy = async (policyId: string) => {
    setBusyId(policyId);
    setBanner(null);
    try {
      await resultsApi.approvePolicy(policyId);
      setBanner({
        tone: "success",
        message: "Policy version approved and unlocked for result batch processing.",
      });
      await loadPolicies();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to approve policy.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const updateBand = (index: number, patch: Partial<PolicyGradingBand>) => {
    setBands((prev) => prev.map((b, i) => (i === index ? { ...b, ...patch } : b)));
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

      <ResultCard className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-[#0f1e3c]">
              Versioned Grading Scales & Eligibility Policies
            </h2>
            <p className="text-xs text-slate-600">
              Immutable policy versions governing grade bands, rounding, pass thresholds,
              compartment limits, and M8 attendance eligibility.
            </p>
          </div>
          <button
            type="button"
            disabled={!directory.canProcess}
            onClick={() => setCreateOpen(true)}
            className="res-btn-primary"
          >
            + Create Policy Version
          </button>
        </div>

        {policies.length === 0 ? (
          <EmptyState
            title="No result policies configured"
            description="Create a CBSE/ICSE or custom grading scale policy version to begin processing results."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {policies.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200/80 bg-white/85 p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[#0f1e3c]">{p.name}</h3>
                      <StatusBadge
                        tone={
                          p.approval_status === "approved"
                            ? "emerald"
                            : p.approval_status === "draft"
                              ? "amber"
                              : "slate"
                        }
                      >
                        {p.approval_status}
                      </StatusBadge>
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-slate-500">
                      {p.policy_code} · v{p.version_number}
                    </p>
                  </div>
                  {p.approval_status === "draft" && directory.canApprovePublish ? (
                    <button
                      type="button"
                      disabled={busyId !== null}
                      onClick={() => handleApprovePolicy(p.id)}
                      className="res-btn-gold !px-3 !py-1.5 text-xs"
                    >
                      Approve
                    </button>
                  ) : null}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700 sm:grid-cols-4">
                  <div>
                    <span className="block text-[10px] uppercase text-slate-500">Pass %</span>
                    <strong>{p.pass_percentage ?? "—"}%</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-slate-500">Subj Min</span>
                    <strong>{p.subject_min_pass_pct ?? "—"}%</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-slate-500">Compartment</span>
                    <strong>Max {p.max_compartment_subjects}</strong>
                  </div>
                  <div>
                    <span className="block text-[10px] uppercase text-slate-500">M8 Attend.</span>
                    <strong>{p.require_attendance_min_pct ?? "—"}%</strong>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {(p.grading_bands_json ?? []).map((b) => (
                    <span
                      key={b.grade}
                      className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#0f1e3c]"
                    >
                      {b.grade}: {b.min_pct}–{b.max_pct}%
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </ResultCard>

      <ModalDialog
        open={createOpen}
        title="Create Result Policy Version"
        subtitle="Policy codes must be lowercase snake_case (e.g. cbse_standard_2026)."
        onClose={() => setCreateOpen(false)}
      >
        <form onSubmit={handleCreatePolicy} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="pol-code" className="mb-1 block text-xs font-semibold text-slate-600">
                Policy Code
              </label>
              <input
                id="pol-code"
                className="res-input font-mono"
                value={policyCode}
                onChange={(e) => setPolicyCode(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="pol-name" className="mb-1 block text-xs font-semibold text-slate-600">
                Display Name
              </label>
              <input
                id="pol-name"
                className="res-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div>
              <label htmlFor="pol-round" className="mb-1 block text-xs font-semibold text-slate-600">
                Rounding Mode
              </label>
              <select
                id="pol-round"
                className="res-select"
                value={roundingMode}
                onChange={(e) => setRoundingMode(e.target.value as RoundingMode)}
              >
                <option value="half_up">Half Up (Standard)</option>
                <option value="half_even">Half Even (Banker&apos;s)</option>
                <option value="floor">Floor</option>
                <option value="ceil">Ceil</option>
              </select>
            </div>
            <div>
              <label htmlFor="pol-prec" className="mb-1 block text-xs font-semibold text-slate-600">
                Decimal Precision
              </label>
              <select
                id="pol-prec"
                className="res-select"
                value={precisionDigits}
                onChange={(e) => setPrecisionDigits(Number(e.target.value))}
              >
                <option value={0}>0 decimals</option>
                <option value={1}>1 decimal</option>
                <option value={2}>2 decimals</option>
              </select>
            </div>
            <div>
              <label htmlFor="pol-pass" className="mb-1 block text-xs font-semibold text-slate-600">
                Overall Pass %
              </label>
              <input
                id="pol-pass"
                type="number"
                className="res-input"
                value={passPct}
                onChange={(e) => setPassPct(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="pol-subj-pass" className="mb-1 block text-xs font-semibold text-slate-600">
                Subject Min Pass %
              </label>
              <input
                id="pol-subj-pass"
                type="number"
                className="res-input"
                value={subjectMinPassPct}
                onChange={(e) => setSubjectMinPassPct(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="pol-comp" className="mb-1 block text-xs font-semibold text-slate-600">
                Max Compartment Subjects
              </label>
              <input
                id="pol-comp"
                type="number"
                min={0}
                max={20}
                className="res-input"
                value={maxCompartments}
                onChange={(e) => setMaxCompartments(e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="pol-att" className="mb-1 block text-xs font-semibold text-slate-600">
                M8 Attendance Min %
              </label>
              <input
                id="pol-att"
                type="number"
                min={0}
                max={100}
                className="res-input"
                value={attendanceMinPct}
                onChange={(e) => setAttendanceMinPct(e.target.value)}
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={makerChecker}
              onChange={(e) => setMakerChecker(e.target.checked)}
            />
            Enforce Maker-Checker Dual Approval before Publication
          </label>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-[#0f1e3c]">Grading Bands</span>
              <button
                type="button"
                onClick={() => setBands(CBSE_PRESET_BANDS)}
                className="text-xs font-semibold text-[#9c7216] underline"
              >
                Reset to CBSE 9-Point Preset
              </button>
            </div>
            <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 p-2.5">
              {bands.map((b, idx) => (
                <div key={idx} className="grid grid-cols-4 gap-2">
                  <input
                    aria-label={`Band ${idx + 1} grade`}
                    className="res-input !py-1 text-xs"
                    value={b.grade}
                    onChange={(e) => updateBand(idx, { grade: e.target.value })}
                  />
                  <input
                    aria-label={`Band ${idx + 1} min percentage`}
                    type="number"
                    step="0.01"
                    className="res-input !py-1 text-xs"
                    value={b.min_pct}
                    onChange={(e) => updateBand(idx, { min_pct: Number(e.target.value) })}
                  />
                  <input
                    aria-label={`Band ${idx + 1} max percentage`}
                    type="number"
                    step="0.01"
                    className="res-input !py-1 text-xs"
                    value={b.max_pct}
                    onChange={(e) => updateBand(idx, { max_pct: Number(e.target.value) })}
                  />
                  <input
                    aria-label={`Band ${idx + 1} grade point`}
                    type="number"
                    step="0.5"
                    className="res-input !py-1 text-xs"
                    value={b.grade_point ?? 0}
                    onChange={(e) => updateBand(idx, { grade_point: Number(e.target.value) })}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="res-btn-ghost">
              Cancel
            </button>
            <button type="submit" disabled={busyId !== null} className="res-btn-primary">
              Save Policy Version
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
