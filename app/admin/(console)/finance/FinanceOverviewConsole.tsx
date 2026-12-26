"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  financeApi,
  formatInrFromPaise,
  type AnomalyRecord,
  type VoucherRecord,
} from "./_lib/api";
import { readOverview, type Overview } from "./_lib/overview";
import { RevenuePanel } from "./_components/RevenuePanel";
import type { FinanceDirectory } from "./_lib/directory";
import { EmptyState, FinCard, InlineBanner, KpiTile, StatusBadge } from "./_components/FinanceUI";

interface OverviewData extends Overview {
  pendingVouchersCount: number | null;
  anomalies: AnomalyRecord[] | null;
}

const NOT_LOADED: OverviewData = {
  incomePaise: null, expensePaise: null, surplusPaise: null, cashPaise: null, receivablesPaise: null,
  revenue: null, campuses: null, pendingVouchersCount: null, anomalies: null,
};

const money = (paise: number | null) => (paise === null ? "—" : formatInrFromPaise(paise));

export function FinanceOverviewConsole({ directory }: { directory: FinanceDirectory }) {
  const [selectedYearId, setSelectedYearId] = useState(directory.defaultYearId);
  const [asOfDate, setAsOfDate] = useState(directory.asOfDate);
  const [data, setData] = useState<OverviewData>(NOT_LOADED);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [banner, setBanner] = useState<{ tone: "error" | "success" | "info"; message: string } | null>(
    null,
  );
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadOverview() {
      setLoading(true);
      try {
        const [ieRes, cfRes, recRes, revRes, vchRes, anomRes, consRes] = await Promise.allSettled([
          selectedYearId
            ? financeApi.getStatement(selectedYearId, "income_expenditure", asOfDate)
            : Promise.resolve(null),
          selectedYearId
            ? financeApi.getStatement(selectedYearId, "cash_flow", asOfDate)
            : Promise.resolve(null),
          financeApi.getReceivables(),
          financeApi.getRevenueAnalytics(),
          financeApi.listVouchers(),
          financeApi.listAnomalies(),
          selectedYearId
            ? financeApi.getConsolidation(selectedYearId, asOfDate)
            : Promise.resolve({ rows: [] }),
        ]);

        if (!active) return;

        const vouchers: VoucherRecord[] | null =
          vchRes.status === "fulfilled" && Array.isArray(vchRes.value.items) ? vchRes.value.items : null;

        setData({
          ...readOverview({ income: ieRes, cashFlow: cfRes, receivables: recRes, revenue: revRes, consolidation: consRes }),
          pendingVouchersCount: vouchers
            ? vouchers.filter((v) => v.status === "pending_approval" || v.status === "draft").length
            : null,
          anomalies:
            anomRes.status === "fulfilled"
              ? Array.isArray(anomRes.value) ? anomRes.value : (anomRes.value.items ?? [])
              : null,
        });
      } catch (err) {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load finance overview.",
        });
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadOverview();
    return () => {
      active = false;
    };
  }, [selectedYearId, asOfDate, reloadTick]);

  async function handleRunAnomalyScan() {
    setScanning(true);
    setBanner(null);
    try {
      await financeApi.scanAnomalies();
      setBanner({
        tone: "success",
        message: "Financial anomaly scan completed. Refreshing risk indicators.",
      });
      setReloadTick((t) => t + 1);
    } catch (err) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Anomaly scan failed.",
      });
    } finally {
      setScanning(false);
    }
  }

  const openPeriods = directory.periods.filter((p) => p.status === "open").length;
  const pendingReopens = directory.reopenRequests.filter((r) => r.status === "pending").length;

  return (
    <div className="space-y-5">
      {banner ? (
        <InlineBanner
          tone={banner.tone}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      ) : null}

      <FinCard className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Financial Year
              </label>
              <select
                className="fin-select min-w-[210px]"
                value={selectedYearId}
                onChange={(e) => setSelectedYearId(e.target.value)}
              >
                {directory.financialYears.length === 0 ? (
                  <option value="">No financial year configured</option>
                ) : (
                  directory.financialYears.map((fy) => (
                    <option key={fy.id} value={fy.id}>
                      {fy.name} ({fy.status})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">As of Date</label>
              <input
                type="date"
                className="fin-input"
                value={asOfDate}
                onChange={(e) => setAsOfDate(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="fin-btn-ghost"
              disabled={loading}
              onClick={() => setReloadTick((t) => t + 1)}
            >
              {loading ? "Refreshing..." : "Refresh Ledger"}
            </button>
            <button
              type="button"
              className="fin-btn-gold"
              disabled={scanning}
              onClick={handleRunAnomalyScan}
            >
              {scanning ? "Scanning..." : "Run Anomaly Scan"}
            </button>
          </div>
        </div>
      </FinCard>

      {directory.financialYears.length === 0 ? (
        <EmptyState
          title="No Financial Year Configured"
          description="Set up your first Financial Year and seed the default Indian School Chart of Accounts before posting journals or viewing statements."
          action={
            <Link href="/admin/finance/accounts" className="fin-btn-primary">
              Configure Financial Year & CoA →
            </Link>
          }
        />
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <KpiTile
          label="Total Income"
          value={money(data.incomePaise)}
          hint="Income & Expenditure ledger"
          tone="emerald"
        />
        <KpiTile
          label="Total Expenditure"
          value={money(data.expensePaise)}
          hint="Posted expense accounts"
          tone="rose"
        />
        <KpiTile
          label="Net Surplus / Deficit"
          value={money(data.surplusPaise)}
          hint={data.surplusPaise === null ? "Not available" : data.surplusPaise >= 0 ? "Surplus position" : "Deficit position"}
          tone={(data.surplusPaise ?? 0) >= 0 ? "gold" : "rose"}
        />
        <KpiTile
          label="Cash & Bank Movement"
          value={money(data.cashPaise)}
          hint="Net change this financial year"
          tone="navy"
        />
        <KpiTile
          label="Fee Receivables"
          value={money(data.receivablesPaise)}
          hint="Synced from M11 receivables"
          tone="amber"
        />
      </div>

      <RevenuePanel loading={loading} revenue={data.revenue} />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <FinCard className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-[#0f1e3c]">
                Multi-Campus Consolidation Snapshot
              </h2>
              <p className="text-xs text-slate-500">
                Live balance summary by cost centre / campus for the selected financial year.
              </p>
            </div>
            <Link href="/admin/finance/statements" className="fin-btn-ghost text-xs">
              Full Statements →
            </Link>
          </div>

          {data.campuses === null ? (
            <p className="text-sm text-slate-600">
              {loading ? "Loading campus figures..." : "Campus figures are not available."}
            </p>
          ) : data.campuses.length === 0 ? (
            <EmptyState
              title="No Campus Consolidation Rows Yet"
              description="Post cost-centre tagged journals or vouchers to view campus-wise income, expenditure, and net surplus."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="fin-table">
                <thead>
                  <tr>
                    <th>Campus / Cost Centre</th>
                    <th className="text-right">Income</th>
                    <th className="text-right">Expenditure</th>
                    <th className="text-right">Net Position</th>
                  </tr>
                </thead>
                <tbody>
                  {data.campuses.map((row) => (
                    <tr key={row.campus}>
                      <td className="font-semibold text-[#0f1e3c]">{row.campus}</td>
                      <td className="text-right font-mono text-emerald-700">{formatInrFromPaise(row.incomePaise)}</td>
                      <td className="text-right font-mono text-rose-700">{formatInrFromPaise(row.expensePaise)}</td>
                      <td className="text-right font-mono font-bold text-[#0f1e3c]">{formatInrFromPaise(row.netPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </FinCard>

        <FinCard className="space-y-4 p-5">
          <div>
            <h2 className="text-base font-bold text-[#0f1e3c]">Controls & Approval Queue</h2>
            <p className="text-xs text-slate-500">
              Maker-checker checkpoints and period locks requiring Principal / Finance review.
            </p>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Vouchers Awaiting Approval</span>
              <StatusBadge tone={data.pendingVouchersCount === null ? "slate" : data.pendingVouchersCount > 0 ? "amber" : "emerald"}>
                {data.pendingVouchersCount ?? "—"}
              </StatusBadge>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Open Accounting Periods</span>
              <StatusBadge tone="navy">{openPeriods}</StatusBadge>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Period Reopen Requests</span>
              <StatusBadge tone={pendingReopens > 0 ? "rose" : "slate"}>
                {pendingReopens}
              </StatusBadge>
            </div>
            <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/80 px-3.5 py-2.5">
              <span className="text-slate-700">Flagged Anomalies</span>
              <StatusBadge tone={data.anomalies === null ? "slate" : data.anomalies.length > 0 ? "rose" : "emerald"}>
                {data.anomalies === null ? "—" : data.anomalies.length}
              </StatusBadge>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <Link href="/admin/finance/journals" className="fin-btn-primary flex-1 text-center">
              Journals & Vouchers
            </Link>
            <Link href="/admin/finance/treasury" className="fin-btn-ghost flex-1 text-center">
              Budgets & Bank
            </Link>
          </div>
        </FinCard>
      </div>

      <FinCard className="p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#0f1e3c]">
              Financial Intelligence & Risk Anomalies
            </h2>
            <p className="text-xs text-slate-500">
              Automated detection of unusual postings, duplicate vouchers, and balance drift.
            </p>
          </div>
          <Link href="/admin/finance/treasury" className="fin-btn-ghost text-xs">
            Open Treasury & Risk →
          </Link>
        </div>

        {data.anomalies === null ? (
          <p className="text-sm text-slate-600">{loading ? "Checking for anomalies..." : "Anomalies could not be loaded."}</p>
        ) : data.anomalies.length === 0 ? (
          <p className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-800">
            No active accounting anomalies detected. Use &ldquo;Run Anomaly Scan&rdquo; above to
            re-evaluate the current ledger.
          </p>
        ) : (
          <div className="space-y-2">
            {data.anomalies.slice(0, 5).map((a) => (
              <div
                key={a.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3"
              >
                <div>
                  <p className="text-sm font-semibold text-[#0f1e3c]">
                    {a.title ?? a.category ?? "Ledger Anomaly"}
                  </p>
                  {a.description ? (
                    <p className="text-xs text-slate-600">{a.description}</p>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge
                    tone={
                      a.severity === "high" || a.severity === "critical"
                        ? "rose"
                        : a.severity === "medium"
                          ? "amber"
                          : "sky"
                    }
                  >
                    {a.severity ?? "info"}
                  </StatusBadge>
                  <StatusBadge tone="slate">{a.status ?? "open"}</StatusBadge>
                </div>
              </div>
            ))}
          </div>
        )}
      </FinCard>
    </div>
  );
}
