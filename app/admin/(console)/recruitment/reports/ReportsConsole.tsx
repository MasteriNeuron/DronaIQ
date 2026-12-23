"use client";

import { useEffect, useState } from "react";
import {
  buildRecCsv,
  downloadCsv,
  formatInrFromPaise,
  parseRupeesToPaise,
  recApi,
  type ExternalAdapterRecord,
  type RecruitmentCostRecord,
  type RequisitionRecord,
} from "../_lib/api";
import type { RecruitmentDirectory } from "../_lib/directory";
import { EmptyState, InlineBanner, ModalDialog, RecCard, StatusBadge } from "../_components/RecUI";

type TabId = "analytics" | "costs" | "adapters";

function asRows(val: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(val)) return val as Array<Record<string, unknown>>;
  if (val && typeof val === "object") {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as Array<Record<string, unknown>>;
  }
  return [];
}

export function ReportsConsole({ directory }: { directory: RecruitmentDirectory }) {
  const [tab, setTab] = useState<TabId>("analytics");
  const [summary, setSummary] = useState<Record<string, unknown> | null>(null);
  const [costs, setCosts] = useState<RecruitmentCostRecord[]>([]);
  const [requisitions, setRequisitions] = useState<RequisitionRecord[]>([]);
  const [adapters, setAdapters] = useState<ExternalAdapterRecord[]>([]);
  const [retentionResult, setRetentionResult] = useState<Record<string, unknown> | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Record Cost Modal
  const [showCost, setShowCost] = useState(false);
  const [costReqId, setCostReqId] = useState("");
  const [costCategory, setCostCategory] = useState<
    "advertising" | "agency_fee" | "assessment" | "background_check" | "travel" | "referral_bonus" | "other"
  >("advertising");
  const [costAmountRs, setCostAmountRs] = useState("5000");
  const [costDate, setCostDate] = useState(directory.todayYmd);
  const [costNote, setCostNote] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      recApi.getSummaryReport().catch(() => null),
      recApi.list<RecruitmentCostRecord>("costs").catch(() => ({ items: [] })),
      recApi.list<RequisitionRecord>("requisitions").catch(() => ({ items: [] })),
      recApi.list<ExternalAdapterRecord>("adapters").catch(() => ({ items: [] })),
    ])
      .then(([sumRes, costRes, reqRes, adRes]) => {
        if (!active) return;
        setSummary(sumRes);
        setCosts(costRes.items ?? []);
        setRequisitions(reqRes.items ?? []);
        setAdapters(adRes.items ?? []);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load recruitment reports");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const vacancyRows = asRows(summary?.vacancies);
  const funnelRows = asRows(summary?.funnel);
  const sourceRows = asRows(summary?.sources);
  const tthData = summary?.time_to_hire;

  function exportSummaryCsv() {
    const headers = ["Report Section", "Key / Label", "Metric 1", "Metric 2"];
    const rows: Array<Array<string | number>> = [];
    for (const r of vacancyRows) {
      rows.push([
        "Vacancy",
        String(r.designation ?? r.requisition_code ?? ""),
        `Open: ${String(r.open_count ?? r.headcount ?? 0)}`,
        `Filled: ${String(r.filled_count ?? 0)}`,
      ]);
    }
    for (const r of funnelRows) {
      rows.push(["Funnel", String(r.stage ?? ""), `Count: ${String(r.count ?? r.applications ?? 0)}`, ""]);
    }
    for (const r of sourceRows) {
      rows.push([
        "Source",
        String(r.source ?? ""),
        `Candidates: ${String(r.candidates ?? r.total ?? 0)}`,
        `Hired: ${String(r.hired ?? 0)}`,
      ]);
    }
    downloadCsv(`recruitment-analytics-${directory.todayYmd}.csv`, buildRecCsv(headers, rows));
  }

  async function handleRecordCost(e: React.FormEvent) {
    e.preventDefault();
    const amt = parseRupeesToPaise(costAmountRs);
    if (!costReqId || amt === null || amt <= 0) {
      setError("Select a requisition and enter a positive rupee amount.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await recApi.recordCost({
        requisition_id: costReqId,
        category: costCategory,
        amount_paise: amt,
        incurred_on: costDate,
        note: costNote.trim() || null,
      });
      setShowCost(false);
      setCostNote("");
      setSuccess("Recruitment expense recorded.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record cost");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVoidCost(costId: string) {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.voidCost(costId, "Voided by second-person reviewer");
      setSuccess("Recruitment cost voided.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to void cost");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleAdapter(key: string, nextStatus: "available" | "unavailable" | "disabled") {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.setAdapter(key, { status: nextStatus, note: `Updated via M14 console to ${nextStatus}` });
      setSuccess(`Adapter "${key}" updated to ${nextStatus}.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update adapter");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRunRetention(dryRun: boolean) {
    setSubmitting(true);
    setError(null);
    try {
      const res = await recApi.runRetention(dryRun);
      setRetentionResult(res);
      setSuccess(dryRun ? "DPDP retention dry-run completed." : "DPDP retention sweep executed.");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to run retention sweep");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}

      <RecCard className="rec-no-print p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["analytics", "Hiring Analytics & Reports"],
                ["costs", `Recruitment Costs (${costs.length})`],
                ["adapters", "Adapters & DPDP Retention"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "rec-btn-primary" : "rec-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "analytics" ? (
              <>
                <button type="button" onClick={exportSummaryCsv} className="rec-btn-ghost">
                  Export CSV
                </button>
                <button type="button" onClick={() => window.print()} className="rec-btn-primary">
                  Print Report
                </button>
              </>
            ) : null}
            {tab === "costs" && directory.canManage ? (
              <button type="button" onClick={() => setShowCost(true)} className="rec-btn-gold">
                + Record Expense
              </button>
            ) : null}
          </div>
        </div>
      </RecCard>

      {tab === "analytics" ? (
        <div className="space-y-5">
          {loading ? (
            <RecCard className="p-8 text-center text-sm text-slate-500">Loading recruitment analytics...</RecCard>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <RecCard className="p-5">
                  <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Vacancy Ageing &amp; Fill Status</h2>
                  {vacancyRows.length === 0 ? (
                    <EmptyState title="No vacancy metrics yet" description="Metrics populate as requisitions open and fill." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="rec-table">
                        <thead>
                          <tr>
                            <th>Position</th>
                            <th>Department</th>
                            <th>Filled / Total</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {vacancyRows.map((v, idx) => (
                            <tr key={String(v.requisition_id ?? idx)}>
                              <td className="font-semibold text-[#0f1e3c]">{String(v.designation ?? "—")}</td>
                              <td>{String(v.department ?? "—")}</td>
                              <td>
                                {String(v.filled_count ?? 0)} / {String(v.headcount ?? 0)}
                              </td>
                              <td>
                                <StatusBadge tone="navy">{String(v.status ?? "open")}</StatusBadge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </RecCard>

                <RecCard className="p-5">
                  <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Source Effectiveness</h2>
                  {sourceRows.length === 0 ? (
                    <EmptyState title="No source metrics yet" description="Register candidates with sources to measure effectiveness." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="rec-table">
                        <thead>
                          <tr>
                            <th>Source</th>
                            <th>Candidates</th>
                            <th>Hired</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sourceRows.map((s, idx) => (
                            <tr key={String(s.source ?? idx)}>
                              <td className="font-semibold capitalize text-[#0f1e3c]">{String(s.source ?? "—")}</td>
                              <td>{String(s.candidates ?? s.total ?? 0)}</td>
                              <td className="font-bold text-emerald-700">{String(s.hired ?? 0)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </RecCard>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                <RecCard className="p-5">
                  <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Pipeline Funnel &amp; Selection Ratios</h2>
                  {funnelRows.length === 0 ? (
                    <EmptyState title="No funnel data yet" description="Applications will populate stage-by-stage conversion counts." />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="rec-table">
                        <thead>
                          <tr>
                            <th>Stage</th>
                            <th>Applications</th>
                          </tr>
                        </thead>
                        <tbody>
                          {funnelRows.map((f, idx) => (
                            <tr key={String(f.stage ?? idx)}>
                              <td className="font-semibold capitalize text-[#0f1e3c]">
                                {String(f.stage ?? "—").replace("_", " ")}
                              </td>
                              <td className="font-bold">{String(f.count ?? f.applications ?? 0)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </RecCard>

                <RecCard className="p-5">
                  <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">Time-to-Hire Summary</h2>
                  {!tthData ? (
                    <EmptyState title="No completed hires yet" description="Time-to-hire calculates calendar days from application to M13 acknowledgement." />
                  ) : (
                    <pre className="max-h-56 overflow-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                      {JSON.stringify(tthData, null, 2)}
                    </pre>
                  )}
                </RecCard>
              </div>
            </>
          )}
        </div>
      ) : null}

      {tab === "costs" ? (
        <RecCard className="p-5">
          {costs.length === 0 ? (
            <EmptyState
              title="No recruitment costs recorded"
              description="Track job-board advertising, agency fees, assessments, BGV, and referral bonuses per requisition."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Category</th>
                    <th>Amount</th>
                    <th>Note</th>
                    <th>Status</th>
                    <th className="text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {costs.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono text-xs">{c.incurred_on}</td>
                      <td className="capitalize font-medium">{c.category.replace("_", " ")}</td>
                      <td className="font-bold text-[#0f1e3c]">{formatInrFromPaise(c.amount_paise)}</td>
                      <td className="text-xs text-slate-600">{c.note ?? "—"}</td>
                      <td>
                        <StatusBadge tone={c.status === "voided" ? "rose" : "emerald"}>
                          {c.status ?? "active"}
                        </StatusBadge>
                      </td>
                      <td className="text-right">
                        {c.status !== "voided" && directory.canManage ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => handleVoidCost(c.id)}
                            className="rec-btn-ghost px-2.5 py-1 text-xs"
                          >
                            Void
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {tab === "adapters" ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <RecCard className="p-5">
            <h2 className="mb-3 text-base font-bold text-[#0f1e3c]">External Module Adapters</h2>
            {adapters.length === 0 ? (
              <EmptyState title="No adapters listed" description="Module adapters default to unavailable until enabled." />
            ) : (
              <div className="space-y-2.5">
                {adapters.map((ad) => (
                  <div
                    key={ad.adapter_key}
                    className="flex items-center justify-between rounded-xl border border-slate-100 bg-white px-3.5 py-2.5 text-sm"
                  >
                    <div>
                      <p className="font-mono text-xs font-bold text-[#0f1e3c]">{ad.adapter_key}</p>
                      {ad.note ? <p className="text-xs text-slate-500">{ad.note}</p> : null}
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusBadge tone={ad.status === "available" ? "emerald" : ad.status === "disabled" ? "rose" : "amber"}>
                        {ad.status}
                      </StatusBadge>
                      {directory.canApprove ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            handleToggleAdapter(
                              ad.adapter_key,
                              ad.status === "available" ? "unavailable" : "available",
                            )
                          }
                          className="rec-btn-ghost px-2.5 py-1 text-xs"
                        >
                          {ad.status === "available" ? "Set Unavailable" : "Mark Available"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </RecCard>

          <RecCard className="p-5">
            <h2 className="mb-2 text-base font-bold text-[#0f1e3c]">DPDP Candidate Retention Sweep</h2>
            <p className="mb-4 text-xs text-slate-600">
              Anonymizes unsuccessful candidates whose retention period has lapsed. Hired candidates
              (owned by M13) and in-flight applications are never touched.
            </p>
            {directory.canApprove ? (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleRunRetention(true)}
                  className="rec-btn-ghost"
                >
                  Run Dry-Run Preview
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleRunRetention(false)}
                  className="rec-btn-primary"
                >
                  Execute Retention Sweep
                </button>
              </div>
            ) : (
              <p className="text-xs text-slate-500">Principal approval required to run retention sweeps.</p>
            )}
            {retentionResult ? (
              <pre className="mt-4 max-h-44 overflow-auto rounded-xl bg-slate-50 p-3 text-xs text-slate-700">
                {JSON.stringify(retentionResult, null, 2)}
              </pre>
            ) : null}
          </RecCard>
        </div>
      ) : null}

      {/* Record Cost Modal */}
      <ModalDialog open={showCost} title="Record Recruitment Expense" onClose={() => setShowCost(false)}>
        <form onSubmit={handleRecordCost} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Requisition *</label>
              <select className="rec-select" value={costReqId} onChange={(e) => setCostReqId(e.target.value)} required>
                <option value="">Select requisition...</option>
                {requisitions.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.designation} · {r.department}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Category</label>
              <select className="rec-select" value={costCategory} onChange={(e) => setCostCategory(e.target.value as typeof costCategory)}>
                <option value="advertising">Advertising</option>
                <option value="agency_fee">Agency Fee</option>
                <option value="assessment">Assessment</option>
                <option value="background_check">Background Check</option>
                <option value="travel">Candidate Travel</option>
                <option value="referral_bonus">Referral Bonus</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Amount (INR) *</label>
              <input className="rec-input" value={costAmountRs} onChange={(e) => setCostAmountRs(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Incurred On *</label>
              <input type="date" className="rec-input" value={costDate} onChange={(e) => setCostDate(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Note</label>
              <input className="rec-input" value={costNote} onChange={(e) => setCostNote(e.target.value)} />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowCost(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Save Expense</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
